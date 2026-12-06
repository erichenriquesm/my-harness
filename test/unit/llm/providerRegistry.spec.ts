import { describe, expect, it } from "bun:test";
import { MissingConfigError } from "../../../src/core/errors.ts";
import { AnthropicLlmProvider } from "../../../src/llm/anthropic/anthropicProvider.ts";
import { GeminiLlmProvider } from "../../../src/llm/gemini/geminiProvider.ts";
import { OpenAILlmProvider } from "../../../src/llm/openai/openaiProvider.ts";
import { createLlmProvider } from "../../../src/llm/providerRegistry.ts";
import { FakeIdGenerator, FakeLlmProvider } from "../../fakes/index.ts";

describe("createLlmProvider (pluggable adapter registry)", () => {
  it("creates Gemini, Anthropic (claude), and OpenAI (gpt) providers", () => {
    const idGenerator = new FakeIdGenerator();

    expect(createLlmProvider({ provider: "gemini", apiKey: "k", idGenerator })).toBeInstanceOf(
      GeminiLlmProvider,
    );
    expect(createLlmProvider({ provider: "anthropic", apiKey: "k", idGenerator })).toBeInstanceOf(
      AnthropicLlmProvider,
    );
    expect(createLlmProvider({ provider: "claude", apiKey: "k", idGenerator })).toBeInstanceOf(
      AnthropicLlmProvider,
    );
    expect(createLlmProvider({ provider: "openai", apiKey: "k", idGenerator })).toBeInstanceOf(
      OpenAILlmProvider,
    );
    expect(createLlmProvider({ provider: "gpt", apiKey: "k", idGenerator })).toBeInstanceOf(
      OpenAILlmProvider,
    );

    const customFake = new FakeLlmProvider([]);
    const customRegistry = new Map([["local", () => customFake]]);
    expect(createLlmProvider({ provider: "local", apiKey: "k", idGenerator }, customRegistry)).toBe(
      customFake,
    );
  });

  it("throws UNSUPPORTED_PROVIDER for unknown providers", () => {
    expect(() =>
      createLlmProvider({
        provider: "unknown-llm",
        apiKey: "test-key",
        idGenerator: new FakeIdGenerator(),
      }),
    ).toThrow(MissingConfigError);
  });
});
