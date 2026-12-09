import type { Session, SubagentRun, SubagentTaskInput, SubagentTaskOutput } from "../../core/types.ts";
import { ScopedToolRegistry } from "../../tools/scopedToolRegistry.ts";
import { runAgentTurn } from "../runAgentTurn.ts";
import { createSubagentUiBridge } from "./uiBridge.ts";
import { resolveTaskConfig } from "./taskResolver.ts";
import {
  DEFAULT_SUBAGENT_MAX_ITERATIONS,
  type SubagentOrchestratorDeps,
} from "./types.ts";

export async function runSingleSubagent(
  task: SubagentTaskInput,
  parentSession: Session,
  nextDepth: number,
  maxDepth: number,
  deps: SubagentOrchestratorDeps,
  signal?: AbortSignal,
): Promise<{ readonly run: SubagentRun; readonly output: SubagentTaskOutput }> {
  const resolved = resolveTaskConfig(task, parentSession, nextDepth, deps);
  if (resolved.error) return failedOutput(resolved.run, resolved.error);

  const initialRun = resolved.run;
  const startedAt = deps.clock.now().getTime();
  await notifyStart(initialRun, parentSession, deps);
  const result = await executeSubagent(task, parentSession, initialRun, nextDepth, maxDepth, deps, signal);
  const completed = result.run;
  const durationMs = Math.max(0, deps.clock.now().getTime() - startedAt);
  await notifyEnd(completed, durationMs, parentSession, deps);
  return result;
}

function failedOutput(run: SubagentRun, error: string) {
  return {
    run,
    output: {
      subagentId: run.id,
      agentName: run.agentName,
      status: "failed" as const,
      summary: "",
      error,
      tokenUsage: run.tokenUsage,
    },
  };
}

async function notifyStart(run: SubagentRun, session: Session, deps: SubagentOrchestratorDeps): Promise<void> {
  deps.uiRenderer.onSubagentStart?.(run.id, run.agentName, run.role);
  await deps.auditLogger.log({
    timestamp: deps.clock.now().toISOString(),
    sessionId: session.id,
    eventType: "subagent_start",
    summary: `${run.agentName}: ${run.role}`,
    ok: true,
    agentId: run.id,
    agentName: run.agentName,
    parentAgentId: "main",
  });
}

async function notifyEnd(
  run: SubagentRun,
  durationMs: number,
  session: Session,
  deps: SubagentOrchestratorDeps,
): Promise<void> {
  deps.uiRenderer.onSubagentEnd?.(run.id, run.agentName, run.status, durationMs);
  await deps.auditLogger.log({
    timestamp: deps.clock.now().toISOString(),
    sessionId: session.id,
    eventType: "subagent_end",
    summary: `${run.agentName} ${run.status}`,
    ok: run.status === "completed",
    durationMs,
    agentId: run.id,
    agentName: run.agentName,
    parentAgentId: "main",
  });
}

async function executeSubagent(
  task: SubagentTaskInput,
  parentSession: Session,
  initialRun: SubagentRun,
  nextDepth: number,
  maxDepth: number,
  deps: SubagentOrchestratorDeps,
  signal?: AbortSignal,
): Promise<{ readonly run: SubagentRun; readonly output: SubagentTaskOutput }> {
  const session = createSubagentSession(parentSession, initialRun);
  const registry = new ScopedToolRegistry(deps.baseToolRegistry, {
    allowedTools: initialRun.allowedTools,
    depth: nextDepth,
    maxDepth,
  });
  try {
    const turn = await runAgentTurn(
      {
        session,
        userPrompt: task.prompt,
        contextWindowTokens: deps.contextWindowTokens,
        maxIterations: deps.subagentMaxIterations ?? DEFAULT_SUBAGENT_MAX_ITERATIONS,
        gitBranch: deps.gitBranch,
        projectInstructions: deps.projectInstructions,
        depth: nextDepth,
        maxDepth,
        systemPromptOverride: initialRun.systemPrompt,
        agentId: initialRun.id,
        agentName: initialRun.agentName,
        agentLabel: `agent:${initialRun.agentName} (${initialRun.id})`,
        parentAgentId: "main",
        disableSessionPersistence: true,
      },
      createTurnDependencies(initialRun, registry, deps),
      signal,
    );
    return completedResult(initialRun, turn, deps);
  } catch (error) {
    return errorResult(initialRun, error, signal, deps);
  }
}

function createSubagentSession(parent: Session, run: SubagentRun): Session {
  return {
    id: parent.id,
    repoRoot: parent.repoRoot,
    model: run.model,
    reasoningEffort: run.reasoningEffort,
    permissionMode: parent.permissionMode ?? "ask",
    messages: run.messages,
    plan: null,
    tokenUsage: run.tokenUsage,
    updatedAt: run.updatedAt,
  };
}

function createTurnDependencies(
  run: SubagentRun,
  toolRegistry: ScopedToolRegistry,
  deps: SubagentOrchestratorDeps,
) {
  return {
    llmProvider: deps.llmProvider,
    toolRegistry,
    approvalPrompter: deps.approvalPrompter,
    sessionStore: deps.sessionStore,
    auditLogger: deps.auditLogger,
    uiRenderer: createSubagentUiBridge(run.id, run.agentName, deps.uiRenderer),
    clock: deps.clock,
    idGenerator: deps.idGenerator,
  };
}

function completedResult(
  initialRun: SubagentRun,
  turn: Awaited<ReturnType<typeof runAgentTurn>>,
  deps: SubagentOrchestratorDeps,
) {
  const status: SubagentRun["status"] = turn.aborted ? "aborted" : "completed";
  const run: SubagentRun = {
    ...initialRun,
    status,
    messages: turn.session.messages,
    tokenUsage: turn.session.tokenUsage,
    summary: turn.finalText,
    updatedAt: deps.clock.now().toISOString(),
  };
  return {
    run,
    output: {
      subagentId: run.id,
      agentName: run.agentName,
      status,
      summary: turn.finalText,
      tokenUsage: run.tokenUsage,
    },
  };
}

function errorResult(
  initialRun: SubagentRun,
  error: unknown,
  signal: AbortSignal | undefined,
  deps: SubagentOrchestratorDeps,
) {
  const message = error instanceof Error ? error.message : String(error);
  const status: SubagentRun["status"] = signal?.aborted ? "aborted" : "failed";
  const run: SubagentRun = {
    ...initialRun,
    status,
    error: message,
    updatedAt: deps.clock.now().toISOString(),
  };
  return {
    run,
    output: {
      subagentId: run.id,
      agentName: run.agentName,
      status,
      summary: "",
      error: message,
      tokenUsage: run.tokenUsage,
    },
  };
}
