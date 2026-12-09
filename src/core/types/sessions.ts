import type { AgentDefinition, SubagentRun } from "./agents.ts";
import type { Message, ReasoningEffort } from "./messages.ts";
import type { TokenUsage } from "./tokenUsage.ts";
import type { PermissionMode } from "./permissions.ts";
import type { TaskPlan } from "./plans.ts";

export interface Session {
  readonly id: string;
  readonly repoRoot: string;
  readonly model: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly permissionMode?: PermissionMode;
  readonly messages: readonly Message[];
  readonly plan: TaskPlan | null;
  readonly tokenUsage: TokenUsage;
  readonly updatedAt: string;
  readonly agentDefinitions?: readonly AgentDefinition[];
  readonly subagents?: readonly SubagentRun[];
  readonly activeAgentId?: string | null;
}

export interface SessionSummary {
  readonly id: string;
  readonly repoRoot: string;
  readonly model: string;
  readonly messageCount: number;
  readonly updatedAt: string;
}
