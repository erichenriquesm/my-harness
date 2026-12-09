import { evaluatePermission } from "../../core/permissionPolicy.ts";
import { HARNESS_ERROR_CODE } from "../../core/errors.ts";
import { AUDIT_EVENT_TYPE, PERMISSION_OUTCOME } from "../../core/types.ts";
import type {
  ApproveToolCallInput,
  DenyToolCallInput,
  LogApprovalInput,
  RequestApprovalInput,
  ToolApprovalResult,
} from "./types/index.ts";

export async function approveToolCall(input: ApproveToolCallInput): Promise<ToolApprovalResult> {
  const { call, session, deps, meta } = input;
  const permission = evaluatePermission({
    toolName: call.name,
    args: call.args,
    repoRoot: session.repoRoot,
    mode: session.permissionMode ?? "ask",
  });
  if (permission.outcome !== PERMISSION_OUTCOME.REQUIRE_CONFIRMATION) return { allowed: true, decision: "auto_allowed" };
  if (!permission.isDestructive && meta.sessionApprovedTools.has(call.name)) {
    return { allowed: true, decision: "auto_allowed" };
  }

  return requestApproval({ ...input, permission });
}

async function requestApproval(input: RequestApprovalInput): Promise<ToolApprovalResult> {
  const { call, session, deps, meta, permission } = input;
  const reason = permission.reason ?? "Sensitive operation requires approval";
  const preview = permission.commandPreview ?? call.name;
  const response = await deps.approvalPrompter.requestApproval({
    toolName: call.name,
    reason,
    commandPreview: preview,
    agentLabel: meta.agentLabel,
  });
  if (response === "deny") return denyToolCall({ ...input, preview, reason });

  if (response === "approve_session" && !permission.isDestructive) {
    meta.sessionApprovedTools.add(call.name);
  }
  await logApproval({ ...input, preview, decision: "approved", ok: true });
  return { allowed: true, decision: "approved" };
}

async function denyToolCall(input: DenyToolCallInput): Promise<ToolApprovalResult> {
  const { call, preview, reason } = input;
  await logApproval({ ...input, decision: "denied", ok: false });
  return {
    allowed: false,
    decision: "denied",
    denialMessage: `${HARNESS_ERROR_CODE.PERMISSION_DENIED}: User denied "${preview}" (${reason}).`,
  };
}

async function logApproval(input: LogApprovalInput): Promise<void> {
  const { call, session, deps, meta, preview, decision, ok } = input;
  await deps.auditLogger.log({
    timestamp: deps.clock.now().toISOString(),
    sessionId: session.id,
    eventType: AUDIT_EVENT_TYPE.APPROVAL,
    toolName: call.name,
    summary: preview,
    decision,
    ok,
    agentId: meta.agentId,
    agentName: meta.agentName,
    parentAgentId: meta.parentAgentId,
  });
}
