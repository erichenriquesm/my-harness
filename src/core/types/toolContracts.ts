import type { TaskPlan } from "./plans.ts";
import type { Session } from "./sessions.ts";
import type { SubagentTaskInput, SubagentTaskOutput } from "./agents.ts";

export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parametersJsonSchema: Record<string, unknown>;
}

export interface ToolExecutionContext {
  readonly repoRoot: string;
  readonly signal?: AbortSignal;
  readonly onPlanUpdated?: (plan: TaskPlan) => void;
  readonly depth?: number;
  readonly maxDepth?: number;
  readonly maxConcurrency?: number;
  readonly getSession?: () => Session;
  readonly updateSession?: (updater: (session: Session) => Session) => void;
  readonly runSubagents?: (tasks: readonly SubagentTaskInput[]) => Promise<readonly SubagentTaskOutput[]>;
}
