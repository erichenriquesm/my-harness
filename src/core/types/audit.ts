export const AUDIT_EVENT_TYPE = {
  TOOL_CALL: "tool_call",
  APPROVAL: "approval",
  LLM_TURN: "llm_turn",
  COMPACTION: "compaction",
  ERROR: "error",
  SUBAGENT_DEFINE: "subagent_define",
  SUBAGENT_START: "subagent_start",
  SUBAGENT_END: "subagent_end",
} as const;

export type AuditEventType = typeof AUDIT_EVENT_TYPE[keyof typeof AUDIT_EVENT_TYPE];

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
