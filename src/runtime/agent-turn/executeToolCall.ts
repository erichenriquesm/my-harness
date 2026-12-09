import { HARNESS_ERROR_CODE } from "../../core/errors.ts";
import { AUDIT_EVENT_TYPE } from "../../core/types.ts";
import type { Session, TaskPlan, ToolCall, ToolResult } from "../../core/types.ts";
import type {
  ExecuteToolCallInput,
  LogToolResultInput,
  RunAgentTurnDeps,
  RunExecutorInput,
  ToolCallRuntimeMeta,
  ToolApprovalResult,
  ToolExecutor,
} from "./types/index.ts";
import { approveToolCall } from "./approveToolCall.ts";

export async function executeToolCall(input: ExecuteToolCallInput): Promise<ToolResult> {
  const { call, session, deps, meta, onPlanUpdated, signal } = input;
  const startedAt = deps.clock.now().getTime();
  const approval = await approveToolCall({ call, session, deps, meta });
  if (!approval.allowed) return deniedResult(call, approval);

  const executor = deps.toolRegistry.get(call.name);
  if (!executor) return unknownToolResult(call);

  deps.uiRenderer.onToolStart?.(call.name, call.args);
  const result = await runExecutor({ call, session, executor, meta, onPlanUpdated, signal });
  await logToolResult({ call, session, deps, meta, decision: approval.decision, result, startedAt });
  deps.uiRenderer.onToolResult?.(result);
  return result;
}

function deniedResult(call: ToolCall, approval: ToolApprovalResult): ToolResult {
  return {
    toolCallId: call.id,
    toolName: call.name,
    ok: false,
    output: approval.denialMessage ?? HARNESS_ERROR_CODE.PERMISSION_DENIED,
  };
}

function unknownToolResult(call: ToolCall): ToolResult {
  return { toolCallId: call.id, toolName: call.name, ok: false, output: `Unknown tool: ${call.name}` };
}

async function runExecutor(input: RunExecutorInput): Promise<ToolResult> {
  const { call, session, executor, meta, onPlanUpdated, signal } = input;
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

async function logToolResult(input: LogToolResultInput): Promise<void> {
  const { call, session, deps, meta, decision, result, startedAt } = input;
  await deps.auditLogger.log({
    timestamp: deps.clock.now().toISOString(),
    sessionId: session.id,
    eventType: AUDIT_EVENT_TYPE.TOOL_CALL,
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
