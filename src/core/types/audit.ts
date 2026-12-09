export type AuditEventType =
  | "tool_call"
  | "approval"
  | "llm_turn"
  | "compaction"
  | "error"
  | "subagent_define"
  | "subagent_start"
  | "subagent_end";

export type AuditDecision = "auto_allowed" | "approved" | "denied";

export interface AuditLogEntry {
  readonly timestamp: string;
  readonly sessionId: string;
  readonly eventType: AuditEventType;
  readonly toolName?: string;
  readonly summary: string;
  readonly decision?: AuditDecision;
  readonly ok: boolean;
  readonly durationMs?: number;
  readonly agentId?: string;
  readonly agentName?: string;
  readonly parentAgentId?: string;
}
