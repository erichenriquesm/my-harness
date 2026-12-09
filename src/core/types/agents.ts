import type { Message, ReasoningEffort } from "./messages.ts";
import type { TokenUsage } from "./tokenUsage.ts";

export interface AgentDefinition {
  readonly name: string;
  readonly description: string;
  readonly systemPrompt: string;
  readonly allowedTools?: readonly string[];
  readonly model?: string;
  readonly reasoningEffort?: ReasoningEffort;
}

export const SUBAGENT_STATUS = {
  RUNNING: "running",
  COMPLETED: "completed",
  FAILED: "failed",
  ABORTED: "aborted",
} as const;

export type SubagentStatus = typeof SUBAGENT_STATUS[keyof typeof SUBAGENT_STATUS];

export interface SubagentRun {
  readonly id: string;
  readonly agentName: string;
  readonly role: string;
  readonly depth: number;
  readonly status: SubagentStatus;
  readonly model: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly systemPrompt: string;
  readonly allowedTools?: readonly string[];
  readonly messages: readonly Message[];
  readonly tokenUsage: TokenUsage;
  readonly summary?: string;
  readonly error?: string;
  readonly updatedAt: string;
}

export interface SubagentTaskInput {
  readonly agentName?: string;
  readonly role?: string;
  readonly systemPrompt?: string;
  readonly prompt: string;
  readonly allowedTools?: readonly string[];
  readonly model?: string;
  readonly reasoningEffort?: ReasoningEffort;
  readonly resumeSubagentId?: string;
}

export interface SubagentTaskOutput {
  readonly subagentId: string;
  readonly agentName: string;
  readonly status: SubagentStatus;
  readonly summary: string;
  readonly error?: string;
  readonly tokenUsage: TokenUsage;
}
