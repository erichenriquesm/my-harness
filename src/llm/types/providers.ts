import type { IdGenerator, LlmProvider } from "../../runtime/contracts.ts";
import type { RetryOptions } from "./retry.ts";

export interface LlmProviderOptions {
  readonly apiKey: string;
  readonly idGenerator: IdGenerator;
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  readonly retryOptions?: Partial<RetryOptions>;
}

export type OpenAIProviderOptions = LlmProviderOptions;
export type AnthropicProviderOptions = LlmProviderOptions;
export type GeminiProviderOptions = LlmProviderOptions;

export interface CreateLlmProviderInput {
  readonly provider: string;
  readonly apiKey: string;
  readonly idGenerator: IdGenerator;
  readonly baseUrl?: string;
}

export type LlmProviderFactory = (input: CreateLlmProviderInput) => LlmProvider;

export interface OpenAIStreamChunk {
  readonly choices?: readonly {
    readonly delta?: {
      readonly content?: string | null;
      readonly tool_calls?: readonly {
        readonly index?: number;
        readonly id?: string;
        readonly function?: { readonly name?: string; readonly arguments?: string };
      }[];
    };
    readonly finish_reason?: string | null;
  }[];
  readonly usage?: {
    readonly prompt_tokens?: number;
    readonly completion_tokens?: number;
    readonly total_tokens?: number;
  };
}

export interface OpenAIToolCallAccumulator {
  id: string;
  name: string;
  argsJson: string;
}
