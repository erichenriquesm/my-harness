import { describe, expect, it } from "bun:test";
import type { Message } from "../../../src/core/types.ts";
import { compactContext } from "../../../src/runtime/compactContext.ts";
import { FakeClock, FakeIdGenerator, FakeLlmProvider } from "../../fakes/index.ts";

describe("TU-07: compactContext", () => {
  it("compacts at >= 80% window without splitting assistant(toolCalls)/tool(toolResult) pairs", async () => {
    const messages: Message[] = [
      { id: "m0", role: "system", content: "sys", createdAt: "2026-12-05T20:00:00Z" },
      { id: "m1", role: "user", content: "old question", createdAt: "2026-12-05T20:00:01Z" },
      {
        id: "m2",
        role: "assistant",
        content: "",
        toolCalls: [{ id: "tc1", name: "readFile", args: { path: "a.ts" } }],
        createdAt: "2026-12-05T20:00:02Z",
      },
      {
        id: "m3",
        role: "tool",
        content: "file a",
        toolResult: { toolCallId: "tc1", toolName: "readFile", ok: true, output: "file a" },
        createdAt: "2026-12-05T20:00:03Z",
      },
      { id: "m4", role: "assistant", content: "old answer", createdAt: "2026-12-05T20:00:04Z" },
      { id: "m5", role: "user", content: "recent question", createdAt: "2026-12-05T20:00:05Z" },
      { id: "m6", role: "assistant", content: "recent answer", createdAt: "2026-12-05T20:00:06Z" },
    ];

    const llmProvider = new FakeLlmProvider([
      async () => [
        {
          type: "turn_complete",
          content: "Summary: read a.ts and answered old question.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 100, completionTokens: 20, totalTokens: 120 },
        },
      ],
    ]);

    const result = await compactContext(
      {
        messages,
        plan: { items: [{ id: "1", title: "Step 1", status: "in_progress" }] },
        model: "test-model",
        reasoningEffort: "auto",
        lastPromptTokens: 850,
        contextWindowTokens: 1000,
      },
      {
        llmProvider,
        clock: new FakeClock(),
        idGenerator: new FakeIdGenerator(),
      },
    );

    expect(result.compacted).toBe(true);
    expect(result.messages[0]?.role).toBe("system");
    expect(result.messages[1]?.content).toContain("Summary: read a.ts");
    expect(result.messages[2]?.id).toBe("m5");
    expect(result.messages[3]?.id).toBe("m6");
  });

  it("does not compact when below 80% threshold", async () => {
    const llmProvider = new FakeLlmProvider([]);
    const messages: Message[] = [
      { id: "m1", role: "user", content: "hi", createdAt: "2026-12-05T20:00:01Z" },
    ];

    const result = await compactContext(
      {
        messages,
        plan: null,
        model: "test-model",
        reasoningEffort: "auto",
        lastPromptTokens: 500,
        contextWindowTokens: 1000,
      },
      {
        llmProvider,
        clock: new FakeClock(),
        idGenerator: new FakeIdGenerator(),
      },
    );

    expect(result.compacted).toBe(false);
    expect(llmProvider.calls.length).toBe(0);
  });
});
