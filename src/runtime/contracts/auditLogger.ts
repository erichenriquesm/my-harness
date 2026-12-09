import type { AuditLogEntry } from "../../core/types.ts";

export interface AuditLogger {
  log(entry: AuditLogEntry): Promise<void>;
}
