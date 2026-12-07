import { describe, expect, it } from "bun:test";
import { PassThrough, Writable } from "node:stream";
import type { Session } from "../../../src/core/types.ts";
import { TuiApp } from "../../../src/cli/tui/app.ts";
import { TuiApprovalPrompter } from "../../../src/cli/tui/approval.ts";
import { TuiRenderer } from "../../../src/cli/tui/renderer.ts";
import { runTui } from "../../../src/cli/tui/runner.ts";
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

describe("TUI runner integration", () => {
  it("runs a turn, streams text into the transcript and prints it on exit", async () => {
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

    const llm = new FakeLlmProvider([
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

    await waitFor(() =>
      app.transcript.lines.some((line) => line.text.includes("Done reading."))
    );
    await waitFor(() => app.isReadingInput);

    stdin.write("/exit\r");
    await runPromise;

    const rendered = stdout.output();
    expect(rendered).toContain("my-harness ready");
    expect(rendered).toContain("❯ hello");
    expect(rendered).toContain("Done reading.");
    expect(rendered).toContain("── transcript ──");

    const lines = app.transcript.lines.map((line) => line.text);
    expect(lines).toContain("❯ hello");
    expect(lines).toContain("◆ Done reading.");
    expect(lines.some((line) => line.startsWith("[context:"))).toBe(true);
  });
});
