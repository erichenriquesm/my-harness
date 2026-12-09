import { CONTROL_INTERRUPT, KEY_CTRL_C_CSI_U } from "../../../src/cli/terminalSequences.ts";
import { afterEach, describe, expect, it } from "bun:test";
import { PassThrough, Writable } from "node:stream";
import type { Session } from "../../../src/core/types.ts";
import { TuiApp } from "../../../src/cli/tui/app.ts";
import { TuiApprovalPrompter } from "../../../src/cli/tui/approval.ts";
import { TuiRenderer } from "../../../src/cli/tui/renderer.ts";
import { runTui } from "../../../src/cli/tui/runner.ts";
import { GeminiLlmProvider } from "../../../src/llm/gemini/geminiProvider.ts";
import {
  FakeAuditLogger,
  FakeClock,
  FakeIdGenerator,
  FakeLlmProvider,
  FakeSessionStore,
  FakeToolRegistry,
} from "../../fakes/index.ts";

function makeSession(): Session {
  return {
    id: "ses_tui",
    repoRoot: "/tmp/my-repo",
    model: "test-model",
    reasoningEffort: "auto",
    permissionMode: "autonomous",
    messages: [],
    plan: null,
    tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, lastPromptTokens: 0 },
    updatedAt: "2026-12-05T20:00:00.000Z",
  };
}

function makeCaptureStream(columns: number, rows: number): {
  stream: NodeJS.WriteStream;
  output: () => string;
} {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(String(chunk));
      callback();
    },
  }) as unknown as NodeJS.WriteStream;
  stream.columns = columns;
  stream.rows = rows;
  return { stream, output: () => chunks.join("") };
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) throw new Error("waitFor timed out");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

let server: ReturnType<typeof Bun.serve> | undefined;
afterEach(() => {
  server?.stop(true);
  server = undefined;
});

describe("TUI runner integration", () => {
  it.each([
    { scenario: "a completed turn", stall: false },
    { scenario: "a stalled Gemini stream", stall: true },
  ])("exits with Ctrl+C after $scenario", async ({ stall }) => {
    const stdin = new PassThrough() as unknown as NodeJS.ReadStream;
    stdin.isRaw = false;
    stdin.setRawMode = () => stdin;

    const stdout = makeCaptureStream(72, 24);

    const app = new TuiApp({
      stdin,
      stdout: stdout.stream,
      useColor: false,
      status: {
        model: "test-model",
        reasoning: "auto",
        permissionMode: "autonomous",
        lastPromptTokens: 0,
        totalTokens: 0,
        contextWindowTokens: 10_000,
        sessionId: "ses_tui",
      },
    });

    if (stall) {
      const chunk = { candidates: [{ content: { role: "model", parts: [{ text: "Partial response" }] } }] };
      server = Bun.serve({
        port: 0,
        fetch() {
          return new Response(new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
            },
          }), { headers: { "content-type": "text/event-stream" } });
        },
      });
    }

    const llm = server ? new GeminiLlmProvider({
      apiKey: "test-key",
      baseUrl: `http://127.0.0.1:${server.port}`,
      idGenerator: new FakeIdGenerator(),
    }) : new FakeLlmProvider([
      async () => [
        { type: "text_delta", text: "Done reading." },
        {
          type: "turn_complete",
          content: "Done reading.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        },
      ],
    ]);

    const sessionStore = new FakeSessionStore();
    const renderer = new TuiRenderer(app);

    const runPromise = runTui({
      session: makeSession(),
      contextWindowTokens: 10_000,
      maxIterations: 5,
      app,
      renderer,
      deps: {
        llmProvider: llm,
        toolRegistry: new FakeToolRegistry(),
        approvalPrompter: new TuiApprovalPrompter(app),
        sessionStore,
        auditLogger: new FakeAuditLogger(),
        uiRenderer: renderer,
        clock: new FakeClock(),
        idGenerator: new FakeIdGenerator(),
      },
    });

    await waitFor(() => app.isReadingInput);
    stdin.write("hello\r");

    await waitFor(() => stdout.output().includes(stall ? "Partial response" : "Done reading."));
    if (stall) {
      expect(app.isReadingInput).toBe(false);
      stdin.write(KEY_CTRL_C_CSI_U);
    }
    await waitFor(() => app.isReadingInput);

    stdin.write(CONTROL_INTERRUPT);
    await runPromise;

    const rendered = stdout.output();
    expect(rendered).toContain("my-harness ready");
    expect(rendered).toContain("❯ hello");
    expect(rendered).toContain(stall ? "Partial response" : "Done reading.");
    expect(rendered).toContain("── transcript ──");

    const lines = app.transcript.lines.map((line) => line.text);
    expect(lines).toContain("❯ hello");
    expect(lines).toContain(stall ? "[interrupted]" : "◆ Done reading.");
    expect(lines.some((line) => line.startsWith("[context:"))).toBe(true);
  });
});
