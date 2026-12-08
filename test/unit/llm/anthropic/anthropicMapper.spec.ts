import { describe, expect, it } from "bun:test";
import type { LlmTurnInput } from "../../../../src/core/types.ts";
import { mapAnthropicRequest, mapStopReason } from "../../../../src/llm/anthropic/anthropicMapper.ts";

const input: LlmTurnInput = {
  model: "claude-sonnet-4-20250514",
  reasoningEffort: "off",
  messages: [],
  tools: [],
};
const createdAt = "2026-12-05T20:00:00Z";

describe("anthropicMapper", () => {
  it("maps system instructions, tool definitions, calls, and results to Messages API blocks", () => {
    const args = { path: "README.md" };
    const schema = { type: "object", properties: { path: { type: "string" } } };
    const body = mapAnthropicRequest({
      ...input,
      messages: [
        { id: "s1", role: "system", content: "First rule", createdAt },
        { id: "s2", role: "system", content: "Second rule", createdAt },
        { id: "u1", role: "user", content: "Read the file", createdAt },
        { id: "a1", role: "assistant", content: "Reading", createdAt, toolCalls: [{ id: "call-1", name: "readFile", args }] },
        { id: "t1", role: "tool", content: "Missing", createdAt, toolResult: { toolCallId: "call-1", toolName: "readFile", ok: false, output: "Missing" } },
      ],
      tools: [{ name: "readFile", description: "Reads a file", parametersJsonSchema: schema }],
    });

    expect(body).toEqual({
      model: input.model,
      stream: true,
      max_tokens: 8192,
      system: "First rule\n\nSecond rule",
      messages: [
        { role: "user", content: [{ type: "text", text: "Read the file" }] },
        { role: "assistant", content: [{ type: "text", text: "Reading" }, { type: "tool_use", id: "call-1", name: "readFile", input: args }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "call-1", content: "Missing", is_error: true }] },
      ],
      tools: [{ name: "readFile", description: "Reads a file", input_schema: schema }],
    });
  });

  it("preserves Anthropic blocks from the previous turn", () => {
    const blocks = [{ type: "thinking", thinking: "Check the path", signature: "opaque" }];
    const body = mapAnthropicRequest({
      ...input,
      messages: [{ id: "a1", role: "assistant", content: "", createdAt, providerMetadata: { anthropicBlocks: blocks } }],
    });
    expect(body.messages).toEqual([{ role: "assistant", content: blocks }]);
  });

  it.each([
    ["low", 1024],
    ["medium", 4096],
    ["high", 16384],
  ] as const)("maps %s reasoning to a token budget", (reasoningEffort, budget) => {
    expect(mapAnthropicRequest({ ...input, reasoningEffort })).toMatchObject({
      max_tokens: budget + 4096,
      thinking: { type: "enabled", budget_tokens: budget },
    });
  });

  it("omits the thinking option for automatic reasoning", () => {
    expect(mapAnthropicRequest({ ...input, reasoningEffort: "auto" })).not.toHaveProperty("thinking");
  });

  it.each(["claude-sonnet-4-6", "claude-opus-4-7", "claude-sonnet-5", "claude-fable-5-2"])(
    "uses adaptive thinking and output effort for %s",
    (model) => {
      const body = mapAnthropicRequest({ ...input, model, reasoningEffort: "medium" });
      expect(body.thinking).toEqual({ type: "adaptive" });
      expect(body.output_config).toEqual({ effort: "medium" });
    },
  );

  it("uses adaptive thinking without an effort override for automatic reasoning on Claude 4.6", () => {
    const body = mapAnthropicRequest({ ...input, model: "claude-sonnet-4-6", reasoningEffort: "auto" });
    expect(body.thinking).toEqual({ type: "adaptive" });
    expect(body).not.toHaveProperty("output_config");
  });

  it.each([
    ["claude-opus-5", { type: "disabled" }],
    ["claude-sonnet-5-5", { type: "between_tools" }],
    ["claude-fable-5-2", undefined],
  ] as const)("maps off using the thinking modes accepted by %s", (model, expected) => {
    expect(mapAnthropicRequest({ ...input, model }).thinking).toEqual(expected);
  });

  it.each([
    ["end_turn", "STOP"],
    ["tool_use", "TOOL_CALLS"],
    ["max_tokens", "MAX_TOKENS"],
    ["unknown", "OTHER"],
  ] as const)("maps stop reason %s", (reason, expected) => {
    expect(mapStopReason(reason)).toBe(expected);
  });
});
