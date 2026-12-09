import type { Message, ReasoningEffort } from "./messages.ts";
import type { ToolCall } from "./toolCalls.ts";
import type { ToolDefinition } from "./toolContracts.ts";

export interface LlmTurnInput {
  readonly model: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly messages: readonly Message[];
  readonly tools: readonly ToolDefinition[];
  readonly includeThoughts?: boolean;
}

export type LlmFinishReason = "STOP" | "MAX_TOKENS" | "TOOL_CALLS" | "OTHER";

export type LlmStreamEvent =
  | { readonly type: "text_delta"; readonly text: string }
  | { readonly type: "thought_delta"; readonly text: string }
  | {
      readonly type: "retry_wait";
      readonly attempt: number;
      readonly maxAttempts: number;
      readonly delayMs: number;
      readonly reason: string;
    }
  | {
      readonly type: "turn_complete";
      readonly content: string;
      readonly toolCalls: readonly ToolCall[];
      readonly finishReason: LlmFinishReason;
      readonly usage: {
        readonly promptTokens: number;
        readonly completionTokens: number;
        readonly totalTokens: number;
      };
      readonly providerMetadata?: Record<string, unknown>;
      readonly hasIncompleteToolCall?: boolean;
    };
