import { AUDIT_EVENT_TYPE, SUBAGENT_STATUS } from "../../core/types.ts";
import type { Session, SubagentRun, SubagentTaskOutput } from "../../core/types.ts";
import { ScopedToolRegistry } from "../../tools/scopedToolRegistry.ts";
import { runAgentTurn } from "../runAgentTurn.ts";
import type { RunAgentTurnDeps, RunAgentTurnInput } from "../runAgentTurn.ts";
import { createSubagentUiBridge } from "./uiBridge.ts";
import { resolveTaskConfig } from "./taskResolver.ts";
import {
  DEFAULT_SUBAGENT_MAX_ITERATIONS,
  type CompletedSubagentResultInput,
  type CreateSubagentTurnDependenciesInput,
  type ExecuteSubagentInput,
  type FailedSubagentResultInput,
  type RunSingleSubagentInput,
  type RunSubagentTurnInput,
  type SubagentEndNotification,
  type SubagentOrchestratorDeps,
  type SubagentStartNotification,
} from "./types/index.ts";

export async function runSingleSubagent(
  input: RunSingleSubagentInput,
  deps: SubagentOrchestratorDeps,
): Promise<{ readonly run: SubagentRun; readonly output: SubagentTaskOutput }> {
  const { task, parentSession, nextDepth, maxDepth, signal } = input;
  const resolved = resolveTaskConfig({ task, parentSession, nextDepth }, deps);
  if (resolved.error) return failedOutput(resolved.run, resolved.error);

  const initialRun = resolved.run;
  const startedAt = deps.clock.now().getTime();
  await notifyStart({ run: initialRun, session: parentSession }, deps);
  const result = await executeSubagent({ ...input, initialRun }, deps);
  const completed = result.run;
  const durationMs = Math.max(0, deps.clock.now().getTime() - startedAt);
  await notifyEnd({ run: completed, durationMs, session: parentSession }, deps);
  return result;
}

function failedOutput(run: SubagentRun, error: string) {
  return {
    run,
    output: {
      subagentId: run.id,
      agentName: run.agentName,
      status: SUBAGENT_STATUS.FAILED,
      summary: "",
      error,
      tokenUsage: run.tokenUsage,
    },
  };
}

async function notifyStart(input: SubagentStartNotification, deps: SubagentOrchestratorDeps): Promise<void> {
  const { run, session } = input;
  deps.uiRenderer.onSubagentStart?.({ subagentId: run.id, agentName: run.agentName, role: run.role });
  await deps.auditLogger.log({
    timestamp: deps.clock.now().toISOString(),
    sessionId: session.id,
    eventType: AUDIT_EVENT_TYPE.SUBAGENT_START,
    summary: `${run.agentName}: ${run.role}`,
    ok: true,
    agentId: run.id,
    agentName: run.agentName,
    parentAgentId: "main",
  });
}

async function notifyEnd(input: SubagentEndNotification, deps: SubagentOrchestratorDeps): Promise<void> {
  const { run, durationMs, session } = input;
  deps.uiRenderer.onSubagentEnd?.({
    subagentId: run.id,
    agentName: run.agentName,
    status: run.status,
    durationMs,
  });
  await deps.auditLogger.log({
    timestamp: deps.clock.now().toISOString(),
    sessionId: session.id,
    eventType: AUDIT_EVENT_TYPE.SUBAGENT_END,
    summary: `${run.agentName} ${run.status}`,
    ok: run.status === SUBAGENT_STATUS.COMPLETED,
    durationMs,
    agentId: run.id,
    agentName: run.agentName,
    parentAgentId: "main",
  });
}

async function executeSubagent(
  input: ExecuteSubagentInput,
  deps: SubagentOrchestratorDeps,
): Promise<{ readonly run: SubagentRun; readonly output: SubagentTaskOutput }> {
  const { parentSession, initialRun, nextDepth, maxDepth } = input;
  const session = createSubagentSession(parentSession, initialRun);
  const registry = new ScopedToolRegistry(deps.baseToolRegistry, {
    allowedTools: initialRun.allowedTools,
    depth: nextDepth,
    maxDepth,
  });
  const turnDependencies = createTurnDependencies({ run: initialRun, toolRegistry: registry, deps });
  return runSubagentTurn({ ...input, initialRun, session }, turnDependencies, deps);
}

async function runSubagentTurn(
  input: RunSubagentTurnInput,
  turnDependencies: RunAgentTurnDeps,
  deps: SubagentOrchestratorDeps,
): Promise<{ readonly run: SubagentRun; readonly output: SubagentTaskOutput }> {
  const { task, initialRun, session, nextDepth, maxDepth, signal } = input;
  try {
    const turn = await runAgentTurn(createTurnInput(input, deps), turnDependencies, signal);
    return completedResult({ initialRun, turn }, deps);
  } catch (error) {
    return errorResult({ initialRun, error, signal }, deps);
  }
}

function createTurnInput(input: RunSubagentTurnInput, deps: SubagentOrchestratorDeps): RunAgentTurnInput {
  const { task, initialRun, session, nextDepth, maxDepth } = input;
  return {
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
  };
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

function createTurnDependencies(input: CreateSubagentTurnDependenciesInput) {
  const { run, toolRegistry, deps } = input;
  return {
    llmProvider: deps.llmProvider,
    toolRegistry,
    approvalPrompter: deps.approvalPrompter,
    sessionStore: deps.sessionStore,
    auditLogger: deps.auditLogger,
    uiRenderer: createSubagentUiBridge({
      subagentId: run.id,
      agentName: run.agentName,
      parentRenderer: deps.uiRenderer,
    }),
    clock: deps.clock,
    idGenerator: deps.idGenerator,
  };
}

function completedResult(input: CompletedSubagentResultInput, deps: SubagentOrchestratorDeps) {
  const { initialRun, turn } = input;
  const status: SubagentRun["status"] = turn.aborted ? SUBAGENT_STATUS.ABORTED : SUBAGENT_STATUS.COMPLETED;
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

function errorResult(input: FailedSubagentResultInput, deps: SubagentOrchestratorDeps) {
  const { initialRun, error, signal } = input;
  const message = error instanceof Error ? error.message : String(error);
  const status: SubagentRun["status"] = signal?.aborted ? SUBAGENT_STATUS.ABORTED : SUBAGENT_STATUS.FAILED;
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
