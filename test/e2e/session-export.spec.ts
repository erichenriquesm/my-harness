import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough, Writable } from "node:stream";
import { runRepl } from "../../src/cli/replRunner.ts";
import { TerminalRenderer } from "../../src/cli/terminalRenderer.ts";
import { TuiApp } from "../../src/cli/tui/app.ts";
import { TuiApprovalPrompter } from "../../src/cli/tui/approval.ts";
import { TuiRenderer } from "../../src/cli/tui/renderer.ts";
import { runTui } from "../../src/cli/tui/runner.ts";
import type { Session } from "../../src/core/types.ts";
import { FakeAuditLogger, FakeClock, FakeIdGenerator, FakeLlmProvider, FakeSessionStore, FakeToolRegistry } from "../fakes/index.ts";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

function makeSession(repoRoot: string, id = "ses_current", text = "hello"): Session {
  return {
    id, repoRoot, model: "test-model", reasoningEffort: "auto", messages: [{ id: "m1", role: "user", content: text, createdAt: "2026-12-10T12:00:00Z" }],
    plan: null, tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, lastPromptTokens: 0 }, updatedAt: "2026-12-10T12:00:00Z",
  };
}
async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "session-export-e2e-")); directories.push(dir); return dir;
}
async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) throw new Error("Timed out waiting for TUI input");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
function capture(columns = 80, rows = 24) {
  const chunks: string[] = [];
  const stream = new Writable({ write(chunk, _encoding, callback) { chunks.push(String(chunk)); callback(); } }) as unknown as NodeJS.WriteStream;
  stream.columns = columns; stream.rows = rows;
  return { stream, output: () => chunks.join("") };
}

describe("Session export E2E", () => {
  it("E2E-01 exports the current session through the REPL", async () => {
    const repo = await tempDir();
    const home = await tempDir();
    const input = new PassThrough() as unknown as NodeJS.ReadStream;
    const output = capture();
    const originalIn = Object.getOwnPropertyDescriptor(process, "stdin");
    const originalOut = Object.getOwnPropertyDescriptor(process, "stdout");
    Object.defineProperty(process, "stdin", { configurable: true, value: input });
    Object.defineProperty(process, "stdout", { configurable: true, value: output.stream });
    input.end("/export current.md\n/exit\n");
    try {
      const session = makeSession(repo);
      const store = new FakeSessionStore();
      const renderer = new TerminalRenderer({ stdout: output.stream, noColor: true });
      await runRepl({ session, contextWindowTokens: 1000, maxIterations: 2, renderer, deps: {
        llmProvider: new FakeLlmProvider([]), toolRegistry: new FakeToolRegistry(), approvalPrompter: { requestApproval: async () => "deny" },
        sessionStore: store, auditLogger: new FakeAuditLogger(), uiRenderer: renderer, clock: new FakeClock(), idGenerator: new FakeIdGenerator(),
      } });
      const markdown = await fs.readFile(path.join(repo, "current.md"), "utf8");
      expect(markdown).toContain("Session ses_current");
      expect(markdown).toContain("hello");
      expect(output.output()).toContain("may contain sensitive data");
    } finally {
      if (originalIn) Object.defineProperty(process, "stdin", originalIn);
      if (originalOut) Object.defineProperty(process, "stdout", originalOut);
    }
  });

  it("E2E-02 exports a selected saved session through the TUI", async () => {
    const repo = await tempDir();
    const input = new PassThrough() as unknown as NodeJS.ReadStream;
    input.isRaw = false; input.setRawMode = () => input;
    const output = capture();
    const app = new TuiApp({ stdin: input, stdout: output.stream, useColor: false, status: {
      model: "test-model", reasoning: "auto", permissionMode: "autonomous", lastPromptTokens: 0, totalTokens: 0, contextWindowTokens: 1000, sessionId: "ses_active",
    } });
    const active = makeSession(repo, "ses_active", "active");
    const saved = makeSession(repo, "ses_previous", "previous content");
    const store = new FakeSessionStore(); await store.save(saved);
    const renderer = new TuiRenderer(app);
    const deps = { llmProvider: new FakeLlmProvider([]), toolRegistry: new FakeToolRegistry(), approvalPrompter: new TuiApprovalPrompter(app), sessionStore: store,
      auditLogger: new FakeAuditLogger(), uiRenderer: renderer, clock: new FakeClock(), idGenerator: new FakeIdGenerator() };
    const run = runTui({ session: active, contextWindowTokens: 1000, maxIterations: 2, app, renderer, deps });
    await waitFor(() => app.isReadingInput);
    input.write("/export previous.md --session ses_previous\r");
    await waitFor(() => app.transcript.lines.some((line) => line.text.includes("sensitive data")));
    input.write("\x04");
    await run;
    const markdown = await fs.readFile(path.join(repo, "previous.md"), "utf8");
    expect(markdown).toContain("Session ses_previous");
    expect(markdown).toContain("previous content");
    expect(markdown).not.toContain("active");
    expect(app.transcript.lines.some((line) => line.text.includes("ses_previous") && line.text.includes("sensitive data"))).toBe(true);
  });
});
