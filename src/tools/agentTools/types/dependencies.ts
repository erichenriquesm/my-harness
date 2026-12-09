import type { AuditLogger, Clock, ToolRegistry } from "../../../runtime/contracts.ts";

export interface DefineAgentToolDeps {
  readonly baseRegistry: ToolRegistry;
  readonly auditLogger: AuditLogger;
  readonly clock: Clock;
}
