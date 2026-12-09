export interface SkillSummary {
  readonly name: string;
  readonly description: string;
  readonly path: string;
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
