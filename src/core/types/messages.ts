import type { ToolCall, ToolResult } from "./toolCalls.ts";

export type MessageRole = "system" | "user" | "assistant" | "tool";

export type ReasoningEffort = "off" | "low" | "medium" | "high" | "auto";

export interface Message {
  readonly id: string;
  readonly role: MessageRole;
  readonly content: string;
  readonly toolCalls?: readonly ToolCall[];
  readonly toolResult?: ToolResult;
  readonly providerMetadata?: Record<string, unknown>;
  readonly createdAt: string;
}

