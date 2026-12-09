export type PermissionMode = "ask" | "auto-edit" | "autonomous";

export const PERMISSION_OUTCOME = {
  ALLOW: "allow",
  REQUIRE_CONFIRMATION: "require_confirmation",
} as const;

export type PermissionOutcome = typeof PERMISSION_OUTCOME[keyof typeof PERMISSION_OUTCOME];

export interface PermissionDecision {
  readonly outcome: PermissionOutcome;
  readonly reason?: string;
  readonly commandPreview?: string;
  readonly isDestructive?: boolean;
}

export interface ApprovalRequest {
  readonly toolName: string;
  readonly reason: string;
  readonly commandPreview: string;
  readonly agentLabel?: string;
}

export interface PermissionEvaluationInput {
  readonly toolName: string;
  readonly args: Record<string, unknown>;
  readonly repoRoot: string;
  readonly mode?: PermissionMode;
}

export interface DestructiveShellPattern {
  readonly pattern: RegExp;
  readonly reason: string;
}
