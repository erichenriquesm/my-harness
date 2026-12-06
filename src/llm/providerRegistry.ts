import { MissingConfigError } from "../core/errors.ts";
import type { IdGenerator, LlmProvider } from "../runtime/contracts.ts";
import { AnthropicLlmProvider } from "./anthropic/anthropicProvider.ts";
import { GeminiLlmProvider } from "./gemini/geminiProvider.ts";
import { OpenAILlmProvider } from "./openai/openaiProvider.ts";

export interface CreateLlmProviderInput {
  readonly provider: string;
  readonly apiKey: string;
  readonly idGenerator: IdGenerator;
  readonly baseUrl?: string;
}

export type LlmProviderFactory = (input: CreateLlmProviderInput) => LlmProvider;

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
      "UNSUPPORTED_PROVIDER",
      `Unsupported LLM provider "${input.provider}". Supported providers: ${supported}.`,
    );
  }
  return factory(input);
}
