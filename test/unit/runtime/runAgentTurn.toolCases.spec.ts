import { describe, expect, it } from "bun:test";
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

describe("runAgentTurn tool edge cases", () => {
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
