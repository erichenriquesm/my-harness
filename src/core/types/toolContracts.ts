import type { TaskPlan } from "./plans.ts";
import type { Session } from "./sessions.ts";
import type { SubagentTaskInput, SubagentTaskOutput } from "./agents.ts";

export const TOOL_NAME = {
  READ_FILE: "readFile",
  LIST_DIRECTORY: "listDirectory",
  SEARCH_TEXT: "searchText",
  FIND_FILES: "findFiles",
  WRITE_FILE: "writeFile",
  EDIT_FILE: "editFile",
  APPLY_PATCH: "applyPatch",
  RUN_COMMAND: "runCommand",
  GIT: "gitTool",
  DEFINE_AGENT: "defineAgent",
  INVOKE_AGENT: "invokeAgent",
  ORCHESTRATE_AGENTS: "orchestrateAgents",
  UPDATE_PLAN: "updatePlan",
} as const;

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
