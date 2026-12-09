import { ThinkingLevel } from "@google/genai";
import { describe, expect, it } from "bun:test";
import { ContextLengthExceededError, LlmQuotaExceededError, LlmTransientError } from "../../../../src/core/errors.ts";
import { classifyGeminiError } from "../../../../src/llm/gemini/geminiErrorClassifier.ts";
import type { Message } from "../../../../src/core/types.ts";
import {
  buildThinkingConfig,
  mapMessagesToGemini,
  mapToolDefinitions,
} from "../../../../src/llm/gemini/geminiMapper.ts";

describe("TU-08: geminiMapper", () => {
  it("maps thinkingBudget for Gemini 2.5 and thinkingLevel for Gemini 3+ without mixing both", () => {
    const cfg25 = buildThinkingConfig("gemini-2.5-flash", "medium");
    expect(cfg25?.thinkingBudget).toBe(4096);
    expect(cfg25?.thinkingLevel).toBeUndefined();

    const cfg3 = buildThinkingConfig("gemini-3-flash-preview", "high");
    expect(cfg3?.thinkingLevel).toBe(ThinkingLevel.HIGH);
    expect(cfg3?.thinkingBudget).toBeUndefined();
  });

  it.each([
    ["gemini-3.5-flash-lite", "off", ThinkingLevel.MINIMAL],
    ["gemini-3-pro-preview", "off", ThinkingLevel.LOW],
    ["gemini-3-pro-preview", "medium", ThinkingLevel.LOW],
    ["gemini-3.1-pro-preview", "medium", ThinkingLevel.MEDIUM],
  ] as const)("maps %s with %s to a supported thinking level", (model, effort, level) => {
    expect(buildThinkingConfig(model, effort)?.thinkingLevel).toBe(level);
  });

  it("uses the minimum budget when thinking cannot be disabled on Gemini 2.5 Pro", () => {
    expect(buildThinkingConfig("gemini-2.5-pro", "off")).toEqual({
      thinkingBudget: 128,
      includeThoughts: false,
    });
    expect(buildThinkingConfig("gemini-2.5-flash", "off")?.thinkingBudget).toBe(0);
  });

  it("preserves thoughtSignature via providerMetadata for same model family and drops on family switch", () => {
    const messages: Message[] = [
      { id: "s1", role: "system", content: "System instructions", createdAt: "2026-12-05T20:00:00Z" },
      { id: "u1", role: "user", content: "Read file", createdAt: "2026-12-05T20:00:01Z" },
      {
        id: "a1",
        role: "assistant",
        content: "",
        toolCalls: [{ id: "tc1", name: "readFile", args: { path: "a.ts" } }],
        providerMetadata: {
          modelFamily: "gemini-2.5",
          geminiParts: [{ functionCall: { id: "tc1", name: "readFile", args: { path: "a.ts" } }, thoughtSignature: "opaque_sig_123" }],
        },
        createdAt: "2026-12-05T20:00:02Z",
      },
      {
        id: "t1",
        role: "tool",
        content: "ok",
        toolResult: { toolCallId: "tc1", toolName: "readFile", ok: true, output: "hello" },
        createdAt: "2026-12-05T20:00:03Z",
      },
    ];

    const sameFamily = mapMessagesToGemini(messages, "gemini-2.5-pro");
    expect(sameFamily.systemInstruction).toBe("System instructions");
    expect((sameFamily.contents[1]?.parts?.[0] as { thoughtSignature?: string })?.thoughtSignature).toBe("opaque_sig_123");

    const switchedFamily = mapMessagesToGemini(messages, "gemini-3-flash-preview");
    expect((switchedFamily.contents[1]?.parts?.[0] as { thoughtSignature?: string })?.thoughtSignature).toBeUndefined();
    expect(switchedFamily.contents[1]?.parts?.[0]?.functionCall?.name).toBe("readFile");
  });

  it("maps tool definitions using parametersJsonSchema and classifies API errors", () => {
    const decls = mapToolDefinitions([
      {
        name: "readFile",
        description: "Reads a file",
        parametersJsonSchema: { type: "object", properties: { path: { type: "string" } } },
      },
    ]);
    expect(decls[0]?.name).toBe("readFile");
    expect(decls[0]?.parametersJsonSchema).toBeDefined();

    expect(classifyGeminiError({ status: 429, message: "RESOURCE_EXHAUSTED" })).toBeInstanceOf(LlmQuotaExceededError);
    const err402 = classifyGeminiError({
      status: 402,
      message: JSON.stringify({ error: { code: 402, message: "Prepayment credits depleted", status: "RESOURCE_EXHAUSTED" } }),
    });
    expect(err402).not.toBeInstanceOf(LlmQuotaExceededError);
    expect(err402.message).toBe("Prepayment credits depleted");

    const err404 = classifyGeminiError(
      new Error(JSON.stringify({ error: { code: 404, message: "Model not found" } })),
    );
    expect(err404.message).toBe("Model not found");
    expect(classifyGeminiError({ status: 400, message: "Request exceeds the maximum token limit" })).toBeInstanceOf(
      ContextLengthExceededError,
    );
    expect(classifyGeminiError({ status: 503, message: "Service Unavailable" })).toBeInstanceOf(LlmTransientError);
  });
});
