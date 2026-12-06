import { describe, expect, it } from "bun:test";
import { MaxDepthReachedError } from "../../../src/core/errors.ts";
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

describe("TU-15 / TU-16: subagentOrchestrator", () => {
  it("TU-15: runs subagent with isolated context, blocks maxDepth, and propagates AbortSignal", async () => {
    let parent = makeParentSession();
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

    const results = await orchestrateSubagents(
      [{ agentName: "explorer", prompt: "List files" }],
      0,
      deps,
      () => parent,
      (u) => {
        parent = u(parent);
      },
    );

    expect(results[0]?.status).toBe("completed");
    expect(results[0]?.summary).toBe("Found 3 files.");
    expect(parent.messages.length).toBe(1);
    expect(parent.subagents?.length).toBe(1);

    // Depth >= maxDepth throws MaxDepthReachedError
    await expect(
      orchestrateSubagents(
        [{ agentName: "explorer", prompt: "Nested" }],
        1,
        deps,
        () => parent,
        (u) => {
          parent = u(parent);
        },
      ),
    ).rejects.toThrow(MaxDepthReachedError);

    // AbortSignal propagates to subagent
    const controller = new AbortController();
    controller.abort();
    const aborted = await orchestrateSubagents(
      [{ agentName: "explorer", prompt: "Should abort" }],
      0,
      deps,
      () => parent,
      (u) => {
        parent = u(parent);
      },
      controller.signal,
    );
    expect(aborted[0]?.status).toBe("aborted");
  });

  it("TU-16: executes parallel batch respecting maxConcurrency = 3 and preserving order", async () => {
    let parent = makeParentSession();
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

    const results = await orchestrateSubagents(
      [
        { role: "t0", prompt: "task 0" },
        { role: "t1", prompt: "task 1" },
        { role: "t2", prompt: "task 2" },
        { role: "t3", prompt: "task 3" },
        { role: "t4", prompt: "task 4" },
      ],
      0,
      {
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
      () => parent,
      (u) => {
        parent = u(parent);
      },
    );

    expect(peak).toBeLessThanOrEqual(3);
    expect(results.length).toBe(5);
    expect(results[0]?.summary).toContain("task 0");
    expect(results[4]?.summary).toContain("task 4");
  });

  it("handles resumeSubagentId, missing agent definition, subagent tool progress, and subagent failure", async () => {
    let parent = makeParentSession();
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

    const first = await orchestrateSubagents(
      [{ agentName: "explorer", prompt: "First" }],
      0,
      deps,
      () => parent,
      (u) => {
        parent = u(parent);
      },
    );
    const subId = first[0]!.subagentId;

    const resumed = await orchestrateSubagents(
      [{ resumeSubagentId: subId, prompt: "Follow up" }],
      0,
      deps,
      () => parent,
      (u) => {
        parent = u(parent);
      },
    );
    expect(resumed[0]?.summary).toBe("Resumed run done.");

    const missingResume = await orchestrateSubagents(
      [{ resumeSubagentId: "sub_missing", prompt: "Follow up" }],
      0,
      deps,
      () => parent,
      (u) => {
        parent = u(parent);
      },
    );
    expect(missingResume[0]?.status).toBe("failed");
    expect(missingResume[0]?.error).toContain("SUBAGENT_NOT_FOUND");

    const missingDef = await orchestrateSubagents(
      [{ agentName: "nonexistent", prompt: "Do work" }],
      0,
      deps,
      () => parent,
      (u) => {
        parent = u(parent);
      },
    );
    expect(missingDef[0]?.status).toBe("failed");

    const crashed = await orchestrateSubagents(
      [{ role: "crasher", systemPrompt: "Crash", prompt: "Go" }],
      0,
      deps,
      () => parent,
      (u) => {
        parent = u(parent);
      },
    );
    expect(crashed[0]?.status).toBe("failed");
    expect(crashed[0]?.error).toContain("provider crashed");
  });
});
