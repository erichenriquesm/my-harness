import type { ApprovalRequest } from "../../core/types.ts";
import type { ApprovalPrompter } from "../../runtime/contracts.ts";
import type { TuiApp } from "./app.ts";

export class TuiApprovalPrompter implements ApprovalPrompter {
  constructor(private readonly app: TuiApp) {}

  requestApproval(request: ApprovalRequest): Promise<"approve" | "approve_session" | "deny"> {
    return this.app.requestApproval(request);
  }
}
