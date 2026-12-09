import type { PermissionMode } from "./permissions.ts";
import type { TaskPlan } from "./plans.ts";

export interface SkillSummary {
  readonly name: string;
  readonly description: string;
  readonly path: string;
}

export interface SystemPromptInput {
  readonly repoRoot: string;
  readonly plan: TaskPlan | null;
  readonly gitBranch?: string;
  readonly permissionMode?: PermissionMode;
  readonly projectInstructions?: ProjectInstructions;
}

export interface ProjectRule {
  readonly name: string;
  readonly content: string;
}

export interface ProjectInstructions {
  readonly agentsMd?: string;
  readonly rules: readonly ProjectRule[];
  readonly skills: readonly SkillSummary[];
}
