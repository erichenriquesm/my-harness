import { describe, expect, it } from "bun:test";
import {
  ContextLengthExceededError,
  LlmQuotaExceededError,
  MaxIterationsReachedError,
} from "../../../src/core/errors.ts";
import type { Session } from "../../../src/core/types.ts";
import { runAgentTurn } from "../../../src/runtime/runAgentTurn.ts";
import {
  FakeApprovalPrompter,
  FakeAuditLogger,
  FakeClock,
  FakeIdGenerator,
  FakeLlmProvider,
  FakeSessionStore,
  FakeToolExecutor,
  FakeToolRegistry,
  FakeUiRenderer,
} from "../../fakes/index.ts";

function makeSession(): Session {
  return {
    id: "ses_1",
    repoRoot: "/tmp/my-repo",
    model: "test-model",
    reasoningEffort: "auto",
    messages: [],
    plan: null,
    tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, lastPromptTokens: 0 },
    updatedAt: "2026-12-05T20:00:00.000Z",
  };
}

describe("TU-05 / TU-06 / TU-09 / TU-10: runAgentTurn", () => {
  it("TU-05: executes full tool loop and persists session", async () => {
    const readTool = new FakeToolExecutor("readFile", async () => ({
      toolCallId: "tc1",
      toolName: "readFile",
      ok: true,
      output: "console.log('hello');",
    }));

    const llmProvider = new FakeLlmProvider([
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [{ id: "tc1", name: "readFile", args: { path: "src/main.ts" } }],
          finishReason: "TOOL_CALLS",
          usage: { promptTokens: 50, completionTokens: 10, totalTokens: 60 },
          providerMetadata: { thoughtSignature: "sig_1" },
        },
      ],
      async () => [
        { type: "text_delta", text: "Done reading." },
        {
          type: "turn_complete",
          content: "Done reading.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 80, completionTokens: 15, totalTokens: 95 },
        },
      ],
    ]);

    const sessionStore = new FakeSessionStore();
    const auditLogger = new FakeAuditLogger();
    const uiRenderer = new FakeUiRenderer();

    const result = await runAgentTurn(
      { session: makeSession(), userPrompt: "Read main.ts", contextWindowTokens: 10000, maxIterations: 25 },
      {
        llmProvider,
        toolRegistry: new FakeToolRegistry([readTool]),
        approvalPrompter: new FakeApprovalPrompter("approve"),
        sessionStore,
        auditLogger,
        uiRenderer,
        clock: new FakeClock(),
        idGenerator: new FakeIdGenerator(),
      },
    );

    expect(result.finalText).toBe("Done reading.");
    expect(result.aborted).toBe(false);
    expect(readTool.calls.length).toBe(1);
    expect(auditLogger.entries.some((e) => e.eventType === "tool_call" && e.ok)).toBe(true);
    expect(await sessionStore.findById("/tmp/my-repo", "ses_1")).not.toBeNull();
  });

  it("TU-06: blocks destructive command when user denies approval", async () => {
    const runCmd = new FakeToolExecutor("runCommand", async () => ({
      toolCallId: "tc1",
      toolName: "runCommand",
      ok: true,
      output: "should not run",
    }));

    const llmProvider = new FakeLlmProvider([
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [{ id: "tc1", name: "runCommand", args: { command: "git push origin main" } }],
          finishReason: "TOOL_CALLS",
          usage: { promptTokens: 40, completionTokens: 10, totalTokens: 50 },
        },
      ],
      async () => [
        {
          type: "turn_complete",
          content: "Understood, aborted push.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 60, completionTokens: 10, totalTokens: 70 },
        },
      ],
    ]);

    const auditLogger = new FakeAuditLogger();
    const approvalPrompter = new FakeApprovalPrompter("deny");

    const result = await runAgentTurn(
      { session: makeSession(), userPrompt: "Push code", contextWindowTokens: 10000, maxIterations: 25 },
      {
        llmProvider,
        toolRegistry: new FakeToolRegistry([runCmd]),
        approvalPrompter,
        sessionStore: new FakeSessionStore(),
        auditLogger,
        uiRenderer: new FakeUiRenderer(),
        clock: new FakeClock(),
        idGenerator: new FakeIdGenerator(),
      },
    );

    expect(runCmd.calls.length).toBe(0);
    expect(approvalPrompter.requests.length).toBe(1);
    expect(auditLogger.entries.some((e) => e.decision === "denied" && !e.ok)).toBe(true);
    expect(result.finalText).toBe("Understood, aborted push.");
  });

  it("TU-09: handles MAX_TOKENS, AbortSignal, and maxIterations", async () => {
    const controller = new AbortController();
    controller.abort();

    const abortedResult = await runAgentTurn(
      { session: makeSession(), userPrompt: "Hello", contextWindowTokens: 10000, maxIterations: 25 },
      {
        llmProvider: new FakeLlmProvider([]),
        toolRegistry: new FakeToolRegistry([]),
        approvalPrompter: new FakeApprovalPrompter("approve"),
        sessionStore: new FakeSessionStore(),
        auditLogger: new FakeAuditLogger(),
        uiRenderer: new FakeUiRenderer(),
        clock: new FakeClock(),
        idGenerator: new FakeIdGenerator(),
      },
      controller.signal,
    );
    expect(abortedResult.aborted).toBe(true);

    const maxIterLlm = new FakeLlmProvider([
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [{ id: "tc1", name: "unknown", args: {} }],
          finishReason: "TOOL_CALLS",
          usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        },
      ],
    ]);

    await expect(
      runAgentTurn(
        { session: makeSession(), userPrompt: "Loop", contextWindowTokens: 10000, maxIterations: 1 },
        {
          llmProvider: maxIterLlm,
          toolRegistry: new FakeToolRegistry([]),
          approvalPrompter: new FakeApprovalPrompter("approve"),
          sessionStore: new FakeSessionStore(),
          auditLogger: new FakeAuditLogger(),
          uiRenderer: new FakeUiRenderer(),
          clock: new FakeClock(),
          idGenerator: new FakeIdGenerator(),
        },
      ),
    ).rejects.toThrow(MaxIterationsReachedError);
  });

  it("TU-10: retries once after reactive compaction on CONTEXT_LENGTH_EXCEEDED and preserves session on LLM_QUOTA_EXCEEDED", async () => {
    const baseSession: Session = {
      ...makeSession(),
      messages: [
        { id: "u1", role: "user", content: "old 1", createdAt: "2026-12-05T20:00:00Z" },
        { id: "a1", role: "assistant", content: "ans 1", createdAt: "2026-12-05T20:00:01Z" },
        { id: "u2", role: "user", content: "old 2", createdAt: "2026-12-05T20:00:02Z" },
        { id: "a2", role: "assistant", content: "ans 2", createdAt: "2026-12-05T20:00:03Z" },
        { id: "u3", role: "user", content: "old 3", createdAt: "2026-12-05T20:00:04Z" },
      ],
    };

    const reactiveLlm = new FakeLlmProvider([
      async () => {
        throw new ContextLengthExceededError();
      },
      async () => [
        {
          type: "turn_complete",
          content: "Compacted summary.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 20, completionTokens: 5, totalTokens: 25 },
        },
      ],
      async () => [
        {
          type: "turn_complete",
          content: "Recovered after compaction.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 30, completionTokens: 10, totalTokens: 40 },
        },
      ],
    ]);

    const recovered = await runAgentTurn(
      { session: baseSession, userPrompt: "Continue", contextWindowTokens: 10000, maxIterations: 5 },
      {
        llmProvider: reactiveLlm,
        toolRegistry: new FakeToolRegistry([]),
        approvalPrompter: new FakeApprovalPrompter("approve"),
        sessionStore: new FakeSessionStore(),
        auditLogger: new FakeAuditLogger(),
        uiRenderer: new FakeUiRenderer(),
        clock: new FakeClock(),
        idGenerator: new FakeIdGenerator(),
      },
    );
    expect(recovered.finalText).toBe("Recovered after compaction.");

    const quotaStore = new FakeSessionStore();
    const quotaLlm = new FakeLlmProvider([
      async () => {
        throw new LlmQuotaExceededError();
      },
    ]);

    await expect(
      runAgentTurn(
        { session: makeSession(), userPrompt: "Hi", contextWindowTokens: 10000, maxIterations: 5 },
        {
          llmProvider: quotaLlm,
          toolRegistry: new FakeToolRegistry([]),
          approvalPrompter: new FakeApprovalPrompter("approve"),
          sessionStore: quotaStore,
          auditLogger: new FakeAuditLogger(),
          uiRenderer: new FakeUiRenderer(),
          clock: new FakeClock(),
          idGenerator: new FakeIdGenerator(),
        },
      ),
    ).rejects.toThrow(LlmQuotaExceededError);
    expect(await quotaStore.findById("/tmp/my-repo", "ses_1")).not.toBeNull();
  });

  it("handles MAX_TOKENS truncation, incomplete tool calls, throwing tools, and plan updates", async () => {
    const throwingTool = new FakeToolExecutor("boom", async () => {
      throw new Error("boom failed");
    });

    const llm = new FakeLlmProvider([
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [],
          finishReason: "MAX_TOKENS",
          hasIncompleteToolCall: true,
          usage: { promptTokens: 20, completionTokens: 10, totalTokens: 30 },
        },
      ],
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [
            { id: "tc1", name: "boom", args: {} },
            { id: "tc2", name: "missingTool", args: {} },
          ],
          finishReason: "TOOL_CALLS",
          usage: { promptTokens: 40, completionTokens: 10, totalTokens: 50 },
        },
      ],
      async () => [
        {
          type: "turn_complete",
          content: "Partial output...",
          toolCalls: [],
          finishReason: "MAX_TOKENS",
          usage: { promptTokens: 60, completionTokens: 20, totalTokens: 80 },
        },
      ],
    ]);

    const uiRenderer = new FakeUiRenderer();
    const res = await runAgentTurn(
      { session: makeSession(), userPrompt: "Go", contextWindowTokens: 10000, maxIterations: 5 },
      {
        llmProvider: llm,
        toolRegistry: new FakeToolRegistry([throwingTool]),
        approvalPrompter: new FakeApprovalPrompter("approve"),
        sessionStore: new FakeSessionStore(),
        auditLogger: new FakeAuditLogger(),
        uiRenderer,
        clock: new FakeClock(),
        idGenerator: new FakeIdGenerator(),
      },
    );

    expect(res.truncated).toBe(true);
    expect(uiRenderer.warnings.length).toBe(2);
    expect(res.session.messages.some((m) => m.content.includes("Tool execution error: boom failed"))).toBe(true);
    expect(res.session.messages.some((m) => m.content.includes("Unknown tool: missingTool"))).toBe(true);
  });

  it("caches 'approve_session' for non-destructive commands while still prompting for destructive ones", async () => {
    const runCmd = new FakeToolExecutor("runCommand", async (args) => ({
      toolCallId: "",
      toolName: "runCommand",
      ok: true,
      output: `ran ${String(args.command)}`,
    }));

    const requests: string[] = [];
    const prompter = {
      async requestApproval(req: { commandPreview: string }) {
        requests.push(req.commandPreview);
        return req.commandPreview.includes("git push") ? ("deny" as const) : ("approve_session" as const);
      },
    };

    const llm = new FakeLlmProvider([
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [
            { id: "tc1", name: "runCommand", args: { command: "bun test" } },
            { id: "tc2", name: "runCommand", args: { command: "bun run typecheck" } },
            { id: "tc3", name: "runCommand", args: { command: "git push origin main" } },
          ],
          finishReason: "TOOL_CALLS",
          usage: { promptTokens: 20, completionTokens: 10, totalTokens: 30 },
        },
      ],
      async () => [
        {
          type: "turn_complete",
          content: "Finished.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 40, completionTokens: 10, totalTokens: 50 },
        },
      ],
    ]);

    const res = await runAgentTurn(
      { session: makeSession(), userPrompt: "Validate and push", contextWindowTokens: 10000, maxIterations: 5 },
      {
        llmProvider: llm,
        toolRegistry: new FakeToolRegistry([runCmd]),
        approvalPrompter: prompter,
        sessionStore: new FakeSessionStore(),
        auditLogger: new FakeAuditLogger(),
        uiRenderer: new FakeUiRenderer(),
        clock: new FakeClock(),
        idGenerator: new FakeIdGenerator(),
      },
    );

    expect(res.finalText).toBe("Finished.");
    // Asked for "bun test" (approve_session), skipped "bun run typecheck", still asked for "git push"
    expect(requests).toEqual(["bun test", "git push origin main"]);
    expect(runCmd.calls.length).toBe(2);
  });
});
