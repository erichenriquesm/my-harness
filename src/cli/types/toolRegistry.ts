import type { AuditLogger, Clock } from "../../runtime/contracts.ts";

export interface CreateToolRegistryInput {
  readonly commandTimeoutMs: number;
  readonly auditLogger: AuditLogger;
  readonly clock: Clock;
}
