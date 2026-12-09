export type PermissionMode = "ask" | "auto-edit" | "autonomous";

export type PermissionOutcome = "allow" | "require_confirmation";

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
