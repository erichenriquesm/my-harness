import { HARNESS_ERROR_CODE, MissingConfigError } from "../core/errors.ts";
import type { LlmProviderFactory, CreateLlmProviderInput } from "./types/providers.ts";
import type { LlmProvider } from "../runtime/contracts.ts";
import { AnthropicLlmProvider } from "./anthropic/anthropicProvider.ts";
import { GeminiLlmProvider } from "./gemini/geminiProvider.ts";
import { OpenAILlmProvider } from "./openai/openaiProvider.ts";

export type { CreateLlmProviderInput, LlmProviderFactory } from "./types/providers.ts";

const createAnthropic: LlmProviderFactory = (input) =>
  new AnthropicLlmProvider({
    apiKey: input.apiKey,
    baseUrl: input.baseUrl,
    idGenerator: input.idGenerator,
  });

const createOpenAI: LlmProviderFactory = (input) =>
  new OpenAILlmProvider({
    apiKey: input.apiKey,
    baseUrl: input.baseUrl,
    idGenerator: input.idGenerator,
  });

const DEFAULT_PROVIDER_FACTORIES = new Map<string, LlmProviderFactory>([
  [
    "gemini",
    (input) =>
      new GeminiLlmProvider({
        apiKey: input.apiKey,
        baseUrl: input.baseUrl,
        idGenerator: input.idGenerator,
      }),
  ],
  ["anthropic", createAnthropic],
  ["claude", createAnthropic],
  ["openai", createOpenAI],
  ["gpt", createOpenAI],
]);

export function createLlmProvider(
  input: CreateLlmProviderInput,
  factories: ReadonlyMap<string, LlmProviderFactory> = DEFAULT_PROVIDER_FACTORIES,
): LlmProvider {
  const key = input.provider.trim().toLowerCase();
  const factory = factories.get(key);
  if (!factory) {
    const supported = [...factories.keys()].join(", ");
    throw new MissingConfigError(
      HARNESS_ERROR_CODE.UNSUPPORTED_PROVIDER,
      `Unsupported LLM provider "${input.provider}". Supported providers: ${supported}.`,
    );
  }
  return factory(input);
}
