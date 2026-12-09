import { describe, expect, it } from "bun:test";
import type { Session } from "../../../src/core/types.ts";
import { orchestrateSubagents } from "../../../src/runtime/subagentOrchestrator.ts";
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

function makeParentSession(): Session {
  return {
    id: "ses_1",
    repoRoot: "/tmp/repo",
    model: "gemini-3.5-flash-lite",
    reasoningEffort: "auto",
    messages: [{ id: "m1", role: "user", content: "Parent context", createdAt: "2026-12-05T21:00:00Z" }],
    plan: null,
    tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, lastPromptTokens: 0 },
    updatedAt: "2026-12-05T21:00:00Z",
    agentDefinitions: [
      {
        name: "explorer",
        description: "Explore code",
        systemPrompt: "Only read files.",
        allowedTools: ["readFile"],
      },
    ],
  };
}

describe("subagentOrchestrator failure and resume cases", () => {
  it("handles resumeSubagentId, missing agent definition, subagent tool progress, and subagent failure", async () => {
    const parent = { current: makeParentSession() };
    const uiRenderer = new FakeUiRenderer();
    const failTool = new FakeToolExecutor("readFile", async () => ({
      toolCallId: "",
      toolName: "readFile",
      ok: false,
      output: "disk error",
    }));

    const llm = new FakeLlmProvider([
      // 1. Subagent calls readFile (which returns ok: false) then finishes
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [{ id: "tc1", name: "readFile", args: { path: "missing.ts" } }],
          finishReason: "TOOL_CALLS",
          usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        },
      ],
      async () => [
        {
          type: "turn_complete",
          content: "Initial run done.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 20, completionTokens: 5, totalTokens: 25 },
        },
      ],
      // 2. Resumed subagent sees prior message and replies
      async (input) => {
        expect(input.messages.some((m) => m.content.includes("Initial run done."))).toBe(true);
        return [
          {
            type: "turn_complete",
            content: "Resumed run done.",
            toolCalls: [],
            finishReason: "STOP",
            usage: { promptTokens: 30, completionTokens: 5, totalTokens: 35 },
          },
        ];
      },
      // 3. Failing subagent throws
      async () => {
        throw new Error("provider crashed");
      },
    ]);

    const deps = {
      llmProvider: llm,
      baseToolRegistry: new FakeToolRegistry([failTool]),
      approvalPrompter: new FakeApprovalPrompter("approve"),
      sessionStore: new FakeSessionStore(),
      auditLogger: new FakeAuditLogger(),
      uiRenderer,
      clock: new FakeClock(),
      idGenerator: new FakeIdGenerator(),
      contextWindowTokens: 10000,
    };

    const run = (input: { readonly tasks: Parameters<typeof orchestrateSubagents>[0]["tasks"]; readonly parentDepth: number }) =>
      orchestrateSubagents({
        ...input,
        deps,
        getParentSession: () => parent.current,
        updateParentSession: (update) => {
          parent.current = update(parent.current);
        },
      });

    const first = await run({ tasks: [{ agentName: "explorer", prompt: "First" }], parentDepth: 0 });
    const subId = first[0]!.subagentId;

    const resumed = await run({ tasks: [{ resumeSubagentId: subId, prompt: "Follow up" }], parentDepth: 0 });
    expect(resumed[0]?.summary).toBe("Resumed run done.");

    const missingResume = await run({
      tasks: [{ resumeSubagentId: "sub_missing", prompt: "Follow up" }],
      parentDepth: 0,
    });
    expect(missingResume[0]?.status).toBe("failed");
    expect(missingResume[0]?.error).toContain("SUBAGENT_NOT_FOUND");

    const missingDef = await run({ tasks: [{ agentName: "nonexistent", prompt: "Do work" }], parentDepth: 0 });
    expect(missingDef[0]?.status).toBe("failed");

    const crashed = await run({
      tasks: [{ role: "crasher", systemPrompt: "Crash", prompt: "Go" }],
      parentDepth: 0,
    });
    expect(crashed[0]?.status).toBe("failed");
    expect(crashed[0]?.error).toContain("provider crashed");
  });
});
