import { describe, expect, it } from "bun:test";
import { MissingConfigError } from "../../../src/core/errors.ts";
import { GeminiLlmProvider } from "../../../src/llm/gemini/geminiProvider.ts";
import { createLlmProvider } from "../../../src/llm/providerRegistry.ts";
import { FakeIdGenerator, FakeLlmProvider } from "../../fakes/index.ts";

describe("createLlmProvider (pluggable adapter registry)", () => {
  it("creates GeminiLlmProvider for 'gemini' and supports custom registered providers", () => {
    const gemini = createLlmProvider({
      provider: "gemini",
      apiKey: "test-key",
      idGenerator: new FakeIdGenerator(),
    });
    expect(gemini).toBeInstanceOf(GeminiLlmProvider);

    const customFake = new FakeLlmProvider([]);
    const customRegistry = new Map([["claude", () => customFake]]);
    const claude = createLlmProvider(
      { provider: "claude", apiKey: "test-key", idGenerator: new FakeIdGenerator() },
      customRegistry,
    );
    expect(claude).toBe(customFake);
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
