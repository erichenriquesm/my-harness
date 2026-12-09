import type { ApprovalRequest } from "../../core/types.ts";

export interface ApprovalPrompter {
  requestApproval(request: ApprovalRequest): Promise<"approve" | "approve_session" | "deny">;
}
