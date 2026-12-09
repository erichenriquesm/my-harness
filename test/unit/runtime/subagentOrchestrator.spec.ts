import { describe, expect, it } from "bun:test";
import { MaxDepthReachedError } from "../../../src/core/errors.ts";
import type { Session } from "../../../src/core/types.ts";
import { orchestrateSubagents } from "../../../src/runtime/subagentOrchestrator.ts";
import type { RunSubagentsTestInput } from "../../types/subagentOrchestrator.ts";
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

function runSubagents(input: RunSubagentsTestInput) {
  return orchestrateSubagents({
    tasks: input.tasks,
    parentDepth: input.parentDepth,
    deps: input.deps,
    getParentSession: () => input.parentSession.current,
    updateParentSession: (update) => {
      input.parentSession.current = update(input.parentSession.current);
    },
    signal: input.signal,
  });
}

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

describe("TU-15 / TU-16: subagentOrchestrator", () => {
  it("TU-15: runs subagent with isolated context, blocks maxDepth, and propagates AbortSignal", async () => {
    const parent = { current: makeParentSession() };
    const llm = new FakeLlmProvider([
      async (input) => {
        // Subagent must NOT inherit parent's "Parent context" message
        expect(input.messages.some((m) => m.content.includes("Parent context"))).toBe(false);
        expect(input.tools.map((t) => t.name)).toEqual(["readFile"]);
        return [
          {
            type: "turn_complete",
            content: "Found 3 files.",
            toolCalls: [],
            finishReason: "STOP",
            usage: { promptTokens: 30, completionTokens: 10, totalTokens: 40 },
          },
        ];
      },
    ]);

    const readTool = new FakeToolExecutor("readFile", async () => ({
      toolCallId: "",
      toolName: "readFile",
      ok: true,
      output: "ok",
    }));
    const writeTool = new FakeToolExecutor("writeFile", async () => ({
      toolCallId: "",
      toolName: "writeFile",
      ok: true,
      output: "ok",
    }));

    const deps = {
      llmProvider: llm,
      baseToolRegistry: new FakeToolRegistry([readTool, writeTool]),
      approvalPrompter: new FakeApprovalPrompter("approve"),
      sessionStore: new FakeSessionStore(),
      auditLogger: new FakeAuditLogger(),
      uiRenderer: new FakeUiRenderer(),
      clock: new FakeClock(),
      idGenerator: new FakeIdGenerator(),
      contextWindowTokens: 10000,
    };

    const results = await runSubagents({
      tasks: [{ agentName: "explorer", prompt: "List files" }],
      parentDepth: 0,
      deps,
      parentSession: parent,
    });

    expect(results[0]?.status).toBe("completed");
    expect(results[0]?.summary).toBe("Found 3 files.");
    expect(parent.current.messages.length).toBe(1);
    expect(parent.current.subagents?.length).toBe(1);

    // Depth >= maxDepth throws MaxDepthReachedError
    await expect(
      runSubagents({
        tasks: [{ agentName: "explorer", prompt: "Nested" }],
        parentDepth: 1,
        deps,
        parentSession: parent,
      }),
    ).rejects.toThrow(MaxDepthReachedError);

    // AbortSignal propagates to subagent
    const controller = new AbortController();
    controller.abort();
    const aborted = await runSubagents({
      tasks: [{ agentName: "explorer", prompt: "Should abort" }],
      parentDepth: 0,
      deps,
      parentSession: parent,
      signal: controller.signal,
    });
    expect(aborted[0]?.status).toBe("aborted");
  });

  it("TU-16: executes parallel batch respecting maxConcurrency = 3 and preserving order", async () => {
    const parent = { current: makeParentSession() };
    let active = 0;
    let peak = 0;

    const llm = new FakeLlmProvider(
      Array.from({ length: 5 }, (_, idx) => async (input) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 10));
        active -= 1;
        const userText = input.messages.find((m) => m.role === "user")?.content ?? "";
        return [
          {
            type: "turn_complete" as const,
            content: `Done ${idx}: ${userText}`,
            toolCalls: [],
            finishReason: "STOP" as const,
            usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
          },
        ];
      }),
    );

    const results = await runSubagents({
      tasks: [
        { role: "t0", prompt: "task 0" },
        { role: "t1", prompt: "task 1" },
        { role: "t2", prompt: "task 2" },
        { role: "t3", prompt: "task 3" },
        { role: "t4", prompt: "task 4" },
      ],
      parentDepth: 0,
      deps: {
        llmProvider: llm,
        baseToolRegistry: new FakeToolRegistry([]),
        approvalPrompter: new FakeApprovalPrompter("approve"),
        sessionStore: new FakeSessionStore(),
        auditLogger: new FakeAuditLogger(),
        uiRenderer: new FakeUiRenderer(),
        clock: new FakeClock(),
        idGenerator: new FakeIdGenerator(),
        contextWindowTokens: 10000,
        maxConcurrency: 3,
      },
      parentSession: parent,
    });

    expect(peak).toBeLessThanOrEqual(3);
    expect(results.length).toBe(5);
    expect(results[0]?.summary).toContain("task 0");
    expect(results[4]?.summary).toContain("task 4");
  });

});
