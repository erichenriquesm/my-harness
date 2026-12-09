import type { Session, TaskPlan, ToolCall, ToolResult } from "../../core/types.ts";
import type {
  RunAgentTurnDeps,
  ToolApprovalResult,
  ToolCallRuntimeMeta,
} from "./types.ts";
import { approveToolCall } from "./approveToolCall.ts";

export async function executeToolCall(
  call: ToolCall,
  session: Session,
  deps: RunAgentTurnDeps,
  meta: ToolCallRuntimeMeta,
  onPlanUpdated: (plan: TaskPlan) => void,
  signal?: AbortSignal,
): Promise<ToolResult> {
  const startedAt = deps.clock.now().getTime();
  const approval = await approveToolCall(call, session, deps, meta);
  if (!approval.allowed) return deniedResult(call, approval);

  const executor = deps.toolRegistry.get(call.name);
  if (!executor) return unknownToolResult(call);

  deps.uiRenderer.onToolStart?.(call.name, call.args);
  const result = await runExecutor(call, session, executor, meta, onPlanUpdated, signal);
  await logToolResult(call, session, deps, meta, approval.decision, result, startedAt);
  deps.uiRenderer.onToolResult?.(result);
  return result;
}

function deniedResult(call: ToolCall, approval: ToolApprovalResult): ToolResult {
  return {
    toolCallId: call.id,
    toolName: call.name,
    ok: false,
    output: approval.denialMessage ?? "PERMISSION_DENIED",
  };
}

function unknownToolResult(call: ToolCall): ToolResult {
  return { toolCallId: call.id, toolName: call.name, ok: false, output: `Unknown tool: ${call.name}` };
}

async function runExecutor(
  call: ToolCall,
  session: Session,
  executor: NonNullable<ReturnType<RunAgentTurnDeps["toolRegistry"]["get"]>>,
  meta: ToolCallRuntimeMeta,
  onPlanUpdated: (plan: TaskPlan) => void,
  signal?: AbortSignal,
): Promise<ToolResult> {
  try {
    return await executor.execute(call.args, {
      repoRoot: session.repoRoot,
      signal,
      onPlanUpdated,
      depth: meta.depth,
      maxDepth: meta.maxDepth,
      maxConcurrency: meta.maxConcurrency,
      getSession: meta.getSession,
      updateSession: meta.updateSession,
      runSubagents: meta.runSubagents,
    });
  } catch (error) {
    return {
      toolCallId: call.id,
      toolName: call.name,
      ok: false,
      output: `Tool execution error: ${errorMessage(error)}`,
    };
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function logToolResult(
  call: ToolCall,
  session: Session,
  deps: RunAgentTurnDeps,
  meta: ToolCallRuntimeMeta,
  decision: ToolApprovalResult["decision"],
  result: ToolResult,
  startedAt: number,
): Promise<void> {
  await deps.auditLogger.log({
    timestamp: deps.clock.now().toISOString(),
    sessionId: session.id,
    eventType: "tool_call",
    toolName: call.name,
    summary: result.ok ? `${call.name} succeeded` : `${call.name} failed: ${result.output.slice(0, 120)}`,
    decision,
    ok: result.ok,
    durationMs: Math.max(0, deps.clock.now().getTime() - startedAt),
    agentId: meta.agentId,
    agentName: meta.agentName,
    parentAgentId: meta.parentAgentId,
  });
}
