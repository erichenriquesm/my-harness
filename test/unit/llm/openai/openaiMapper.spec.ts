import { describe, expect, it } from "bun:test";
import type { LlmTurnInput } from "../../../../src/core/types.ts";
import { mapFinishReason, mapOpenAIRequest } from "../../../../src/llm/openai/openaiMapper.ts";

const input: LlmTurnInput = {
  model: "gpt-4.1",
  reasoningEffort: "off",
  messages: [],
  tools: [],
};
const createdAt = "2026-12-05T20:00:00Z";
const schema = { type: "object", properties: { path: { type: "string" } } };
const tool = { name: "readFile", description: "Reads a file", parametersJsonSchema: schema };

describe("openaiMapper", () => {
  it("maps instructions, tool definitions, calls, and results to Chat Completions messages", () => {
    const args = { path: "README.md" };
    const body = mapOpenAIRequest({
      ...input,
      messages: [
        { id: "s1", role: "system", content: "Follow the rules", createdAt },
        { id: "u1", role: "user", content: "Read the file", createdAt },
        { id: "a1", role: "assistant", content: "", createdAt, toolCalls: [{ id: "call-1", name: "readFile", args }] },
        { id: "t1", role: "tool", content: "File contents", createdAt, toolResult: { toolCallId: "call-1", toolName: "readFile", ok: true, output: "File contents" } },
      ],
      tools: [tool],
    });

    expect(body).toEqual({
      model: input.model,
      stream: true,
      stream_options: { include_usage: true },
      messages: [
        { role: "system", content: "Follow the rules" },
        { role: "user", content: "Read the file" },
        { role: "assistant", content: null, tool_calls: [{ id: "call-1", type: "function", function: { name: "readFile", arguments: JSON.stringify(args) } }] },
        { role: "tool", tool_call_id: "call-1", content: "File contents" },
      ],
      tools: [{ type: "function", function: { name: "readFile", description: "Reads a file", parameters: schema } }],
    });
  });

  it.each([
    ["gpt-5.5", "medium", "medium"],
    ["gpt-4.1", "medium", undefined],
    ["gpt-4o-2024-08-06", "high", undefined],
    ["gpt-4.1", "auto", undefined],
    ["gpt-5.6-sol", "auto", "none"],
    ["gpt-5.6-sol", "off", "none"],
    ["gpt-6-sol", "high", "none"],
    ["gpt-6-luna", "medium", "none"],
  ] as const)("maps reasoning for %s in %s mode with tools", (model, reasoningEffort, expected) => {
    const body = mapOpenAIRequest({ ...input, model, reasoningEffort, tools: [tool] });
    if (expected === undefined) {
      expect(body).not.toHaveProperty("reasoning_effort");
    } else {
      expect(body.reasoning_effort).toBe(expected);
    }
  });

  it("omits automatic reasoning and tools for GPT-5.6 when no tools are supplied", () => {
    const body = mapOpenAIRequest({ ...input, model: "gpt-5.6-sol", reasoningEffort: "auto" });
    expect(body).not.toHaveProperty("reasoning_effort");
    expect(body).not.toHaveProperty("tools");
  });

  it("preserves explicit reasoning for Luna when no tools are supplied", () => {
    const body = mapOpenAIRequest({ ...input, model: "gpt-6-luna", reasoningEffort: "high" });
    expect(body.reasoning_effort).toBe("high");
  });

  it.each([
    ["stop", "STOP"],
    ["tool_calls", "TOOL_CALLS"],
    ["length", "MAX_TOKENS"],
    ["unknown", "OTHER"],
  ] as const)("maps finish reason %s", (reason, expected) => {
    expect(mapFinishReason(reason)).toBe(expected);
  });
});
