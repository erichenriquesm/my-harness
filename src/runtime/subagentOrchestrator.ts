import { MaxDepthReachedError } from "../core/errors.ts";
import type {
  AgentDefinition,
  ProjectInstructions,
  Session,
  SubagentRun,
  SubagentTaskInput,
  SubagentTaskOutput,
  TokenUsage,
  ToolResult,
} from "../core/types.ts";
import { ScopedToolRegistry } from "../tools/scopedToolRegistry.ts";
import type {
  ApprovalPrompter,
  AuditLogger,
  Clock,
  IdGenerator,
  LlmProvider,
  SessionStore,
  ToolRegistry,
  UiRenderer,
} from "./contracts.ts";
import { runAgentTurn } from "./runAgentTurn.ts";

const DEFAULT_SUBAGENT_MAX_ITERATIONS = 15;
const DEFAULT_MAX_DEPTH = 1;
const DEFAULT_MAX_CONCURRENCY = 3;

export interface SubagentOrchestratorDeps {
  readonly llmProvider: LlmProvider;
  readonly baseToolRegistry: ToolRegistry;
  readonly approvalPrompter: ApprovalPrompter;
  readonly sessionStore: SessionStore;
  readonly auditLogger: AuditLogger;
  readonly uiRenderer: UiRenderer;
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
  readonly contextWindowTokens: number;
  readonly gitBranch?: string;
  readonly projectInstructions?: ProjectInstructions;
  readonly maxDepth?: number;
  readonly maxConcurrency?: number;
  readonly subagentMaxIterations?: number;
}

const ZERO_USAGE: TokenUsage = {
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  lastPromptTokens: 0,
};

function createSubagentUiBridge(
  subagentId: string,
  agentName: string,
  parentRenderer: UiRenderer,
): UiRenderer {
  return {
    onTextDelta: () => {
      // Suppress raw parallel text streaming; summary is returned to coordinator.
    },
    onToolStart: (toolName, args) => {
      const preview = typeof args.path === "string"
        ? args.path
        : typeof args.command === "string"
          ? args.command
          : typeof args.query === "string"
            ? args.query
            : "";
      const label = preview.length > 0 ? `${toolName} (${preview.slice(0, 50)})` : toolName;
      parentRenderer.onSubagentProgress?.(subagentId, agentName, label);
    },
    onToolResult: (result: ToolResult) => {
      if (!result.ok) {
        parentRenderer.onSubagentProgress?.(subagentId, agentName, `${result.toolName} failed`);
      }
    },
    onWarning: (message) => {
      parentRenderer.onSubagentProgress?.(subagentId, agentName, `warning: ${message}`);
    },
  };
}

function buildSubagentSystemPrompt(
  basePrompt: string,
  repoRoot: string,
  role: string,
): string {
  return [
    basePrompt.trim(),
    "",
    `Workspace root: ${repoRoot}`,
    `Delegated role: ${role}`,
    "You are a focused subagent. Complete your assigned task concisely and return a clear summary of findings or changes.",
  ].join("\n");
}

function resolveTaskConfig(
  task: SubagentTaskInput,
  parentSession: Session,
  nextDepth: number,
  deps: SubagentOrchestratorDeps,
): { readonly run: SubagentRun; readonly error?: string } {
  if (task.resumeSubagentId) {
    const existing = (parentSession.subagents ?? []).find((s) => s.id === task.resumeSubagentId);
    if (!existing) {
      return {
        run: {
          id: task.resumeSubagentId,
          agentName: task.agentName ?? "unknown",
          role: task.role ?? "resume",
          depth: nextDepth,
          status: "failed",
          model: parentSession.model,
          reasoningEffort: parentSession.reasoningEffort,
          systemPrompt: "",
          messages: [],
          tokenUsage: ZERO_USAGE,
          error: `SUBAGENT_NOT_FOUND: Subagent "${task.resumeSubagentId}" not found.`,
          updatedAt: deps.clock.now().toISOString(),
        },
        error: `SUBAGENT_NOT_FOUND: Subagent "${task.resumeSubagentId}" not found.`,
      };
    }
    return { run: { ...existing, status: "running" } };
  }

  const definitions: readonly AgentDefinition[] = parentSession.agentDefinitions ?? [];
  const def = task.agentName ? definitions.find((d) => d.name === task.agentName) : undefined;
  if (task.agentName && !def && !task.systemPrompt) {
    const msg = `Agent definition "${task.agentName}" not found. Call defineAgent first or provide systemPrompt.`;
    return {
      run: {
        id: `sub_${deps.idGenerator.next()}`,
        agentName: task.agentName,
        role: task.role ?? task.agentName,
        depth: nextDepth,
        status: "failed",
        model: parentSession.model,
        reasoningEffort: parentSession.reasoningEffort,
        systemPrompt: "",
        messages: [],
        tokenUsage: ZERO_USAGE,
        error: msg,
        updatedAt: deps.clock.now().toISOString(),
      },
      error: msg,
    };
  }

  const agentName = def?.name ?? task.agentName ?? task.role ?? "specialist";
  const role = task.role ?? def?.description ?? agentName;
  const rawSystemPrompt = task.systemPrompt ?? def?.systemPrompt ?? "You are a specialized engineering subagent.";
  const allowedTools = task.allowedTools ?? def?.allowedTools;
  const model = task.model ?? def?.model ?? parentSession.model;
  const reasoningEffort = task.reasoningEffort ?? def?.reasoningEffort ?? parentSession.reasoningEffort;

  return {
    run: {
      id: `sub_${deps.idGenerator.next()}`,
      agentName,
      role,
      depth: nextDepth,
      status: "running",
      model,
      reasoningEffort,
      systemPrompt: buildSubagentSystemPrompt(rawSystemPrompt, parentSession.repoRoot, role),
      allowedTools,
      messages: [],
      tokenUsage: ZERO_USAGE,
      updatedAt: deps.clock.now().toISOString(),
    },
  };
}

async function runSingleSubagent(
  task: SubagentTaskInput,
  parentSession: Session,
  nextDepth: number,
  maxDepth: number,
  deps: SubagentOrchestratorDeps,
  signal?: AbortSignal,
): Promise<{ readonly run: SubagentRun; readonly output: SubagentTaskOutput }> {
  const resolved = resolveTaskConfig(task, parentSession, nextDepth, deps);
  if (resolved.error) {
    return {
      run: resolved.run,
      output: {
        subagentId: resolved.run.id,
        agentName: resolved.run.agentName,
        status: "failed",
        summary: "",
        error: resolved.error,
        tokenUsage: resolved.run.tokenUsage,
      },
    };
  }

  const initialRun = resolved.run;
  const startedAt = deps.clock.now().getTime();
  deps.uiRenderer.onSubagentStart?.(initialRun.id, initialRun.agentName, initialRun.role);

  await deps.auditLogger.log({
    timestamp: deps.clock.now().toISOString(),
    sessionId: parentSession.id,
    eventType: "subagent_start",
    summary: `${initialRun.agentName}: ${initialRun.role}`,
    ok: true,
    agentId: initialRun.id,
    agentName: initialRun.agentName,
    parentAgentId: "main",
  });

  const subSession: Session = {
    id: parentSession.id,
    repoRoot: parentSession.repoRoot,
    model: initialRun.model,
    reasoningEffort: initialRun.reasoningEffort,
    permissionMode: parentSession.permissionMode ?? "ask",
    messages: initialRun.messages,
    plan: null,
    tokenUsage: initialRun.tokenUsage,
    updatedAt: initialRun.updatedAt,
  };

  const scopedRegistry = new ScopedToolRegistry(deps.baseToolRegistry, {
    allowedTools: initialRun.allowedTools,
    depth: nextDepth,
    maxDepth,
  });

  let finalRun: SubagentRun;
  let output: SubagentTaskOutput;

  try {
    const turnResult = await runAgentTurn(
      {
        session: subSession,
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
      {
        llmProvider: deps.llmProvider,
        toolRegistry: scopedRegistry,
        approvalPrompter: deps.approvalPrompter,
        sessionStore: deps.sessionStore,
        auditLogger: deps.auditLogger,
        uiRenderer: createSubagentUiBridge(initialRun.id, initialRun.agentName, deps.uiRenderer),
        clock: deps.clock,
        idGenerator: deps.idGenerator,
      },
      signal,
    );

    const status = turnResult.aborted ? "aborted" : "completed";
    finalRun = {
      ...initialRun,
      status,
      messages: turnResult.session.messages,
      tokenUsage: turnResult.session.tokenUsage,
      summary: turnResult.finalText,
      updatedAt: deps.clock.now().toISOString(),
    };
    output = {
      subagentId: finalRun.id,
      agentName: finalRun.agentName,
      status,
      summary: turnResult.finalText,
      tokenUsage: finalRun.tokenUsage,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = signal?.aborted ? "aborted" : "failed";
    finalRun = {
      ...initialRun,
      status,
      error: message,
      updatedAt: deps.clock.now().toISOString(),
    };
    output = {
      subagentId: finalRun.id,
      agentName: finalRun.agentName,
      status,
      summary: "",
      error: message,
      tokenUsage: finalRun.tokenUsage,
    };
  }

  const durationMs = Math.max(0, deps.clock.now().getTime() - startedAt);
  deps.uiRenderer.onSubagentEnd?.(finalRun.id, finalRun.agentName, finalRun.status, durationMs);

  await deps.auditLogger.log({
    timestamp: deps.clock.now().toISOString(),
    sessionId: parentSession.id,
    eventType: "subagent_end",
    summary: `${finalRun.agentName} ${finalRun.status}`,
    ok: finalRun.status === "completed",
    durationMs,
    agentId: finalRun.id,
    agentName: finalRun.agentName,
    parentAgentId: "main",
  });

  return { run: finalRun, output };
}

export async function orchestrateSubagents(
  tasks: readonly SubagentTaskInput[],
  parentDepth: number,
  deps: SubagentOrchestratorDeps,
  getParentSession: () => Session,
  updateParentSession: (updater: (session: Session) => Session) => void,
  signal?: AbortSignal,
): Promise<readonly SubagentTaskOutput[]> {
  const maxDepth = deps.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxConcurrency = Math.max(1, deps.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY);

  if (parentDepth >= maxDepth) {
    throw new MaxDepthReachedError(maxDepth);
  }

  if (tasks.length === 0) return [];

  const parentSession = getParentSession();
  const nextDepth = parentDepth + 1;
  const results = new Array<SubagentTaskOutput>(tasks.length);
  const completedRuns = new Array<SubagentRun>(tasks.length);
  let cursor = 0;

  const worker = async () => {
    while (cursor < tasks.length) {
      const idx = cursor;
      cursor += 1;
      const task = tasks[idx];
      if (!task) continue;

      const { run, output } = await runSingleSubagent(
        task,
        parentSession,
        nextDepth,
        maxDepth,
        deps,
        signal,
      );
      completedRuns[idx] = run;
      results[idx] = output;
    }
  };

  const workerCount = Math.min(maxConcurrency, tasks.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  updateParentSession((session) => {
    const existing = [...(session.subagents ?? [])];
    for (const run of completedRuns) {
      if (!run) continue;
      const existingIdx = existing.findIndex((item) => item.id === run.id);
      if (existingIdx >= 0) {
        existing[existingIdx] = run;
        continue;
      }
      existing.push(run);
    }
    return {
      ...session,
      subagents: existing,
      updatedAt: deps.clock.now().toISOString(),
    };
  });

  return results;
}
