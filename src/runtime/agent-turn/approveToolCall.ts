import { evaluatePermission } from "../../core/permissionPolicy.ts";
import type { Session, ToolCall } from "../../core/types.ts";
import type { RunAgentTurnDeps, ToolApprovalResult, ToolCallRuntimeMeta } from "./types.ts";

export async function approveToolCall(
  call: ToolCall,
  session: Session,
  deps: RunAgentTurnDeps,
  meta: ToolCallRuntimeMeta,
): Promise<ToolApprovalResult> {
  const permission = evaluatePermission(
    call.name,
    call.args,
    session.repoRoot,
    session.permissionMode ?? "ask",
  );
  if (permission.outcome !== "require_confirmation") return { allowed: true, decision: "auto_allowed" };
  if (!permission.isDestructive && meta.sessionApprovedTools.has(call.name)) {
    return { allowed: true, decision: "auto_allowed" };
  }

  return requestApproval(call, session, deps, meta, permission);
}

async function requestApproval(
  call: ToolCall,
  session: Session,
  deps: RunAgentTurnDeps,
  meta: ToolCallRuntimeMeta,
  permission: ReturnType<typeof evaluatePermission>,
): Promise<ToolApprovalResult> {
  const reason = permission.reason ?? "Sensitive operation requires approval";
  const preview = permission.commandPreview ?? call.name;
  const response = await deps.approvalPrompter.requestApproval({
    toolName: call.name,
    reason,
    commandPreview: preview,
    agentLabel: meta.agentLabel,
  });
  if (response === "deny") return denyToolCall(call, session, deps, meta, preview, reason);

  if (response === "approve_session" && !permission.isDestructive) {
    meta.sessionApprovedTools.add(call.name);
  }
  await logApproval(call, session, deps, meta, preview, "approved", true);
  return { allowed: true, decision: "approved" };
}

async function denyToolCall(
  call: ToolCall,
  session: Session,
  deps: RunAgentTurnDeps,
  meta: ToolCallRuntimeMeta,
  preview: string,
  reason: string,
): Promise<ToolApprovalResult> {
  await logApproval(call, session, deps, meta, preview, "denied", false);
  return {
    allowed: false,
    decision: "denied",
    denialMessage: `PERMISSION_DENIED: User denied "${preview}" (${reason}).`,
  };
}

async function logApproval(
  call: ToolCall,
  session: Session,
  deps: RunAgentTurnDeps,
  meta: ToolCallRuntimeMeta,
  preview: string,
  decision: "approved" | "denied",
  ok: boolean,
): Promise<void> {
  await deps.auditLogger.log({
    timestamp: deps.clock.now().toISOString(),
    sessionId: session.id,
    eventType: "approval",
    toolName: call.name,
    summary: preview,
    decision,
    ok,
    agentId: meta.agentId,
    agentName: meta.agentName,
    parentAgentId: meta.parentAgentId,
  });
}
