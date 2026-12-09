import type {
  AgentDefinition,
  Session,
  SubagentRun,
  SubagentTaskInput,
} from "../../core/types.ts";
import type { SubagentOrchestratorDeps } from "./types.ts";
import { ZERO_USAGE } from "./types.ts";

interface ResolvedSubagent {
  readonly run: SubagentRun;
  readonly error?: string;
}

export function resolveTaskConfig(
  task: SubagentTaskInput,
  parentSession: Session,
  nextDepth: number,
  deps: SubagentOrchestratorDeps,
): ResolvedSubagent {
  if (task.resumeSubagentId) return resolveExistingRun(task, parentSession, nextDepth, deps);

  const definitions: readonly AgentDefinition[] = parentSession.agentDefinitions ?? [];
  const definition = task.agentName ? definitions.find((item) => item.name === task.agentName) : undefined;
  if (task.agentName && !definition && !task.systemPrompt) {
    return createFailedRun(task, parentSession, nextDepth, deps);
  }

  return { run: createRun(task, parentSession, definition, nextDepth, deps) };
}

function resolveExistingRun(
  task: SubagentTaskInput,
  session: Session,
  depth: number,
  deps: SubagentOrchestratorDeps,
): ResolvedSubagent {
  const existing = session.subagents?.find((run) => run.id === task.resumeSubagentId);
  if (existing) return { run: { ...existing, status: "running" } };
  const error = `SUBAGENT_NOT_FOUND: Subagent "${task.resumeSubagentId}" not found.`;
  const run = failedRun(task.resumeSubagentId!, task, session, depth, error, deps);
  return { run: { ...run, role: task.role ?? "resume" }, error };
}

function createFailedRun(
  task: SubagentTaskInput,
  session: Session,
  depth: number,
  deps: SubagentOrchestratorDeps,
): ResolvedSubagent {
  const error = `Agent definition "${task.agentName}" not found. Call defineAgent first or provide systemPrompt.`;
  const run = failedRun(`sub_${deps.idGenerator.next()}`, task, session, depth, error, deps);
  return { run, error };
}

function failedRun(
  id: string,
  task: SubagentTaskInput,
  session: Session,
  depth: number,
  error: string,
  deps: SubagentOrchestratorDeps,
): SubagentRun {
  return {
    id,
    agentName: task.agentName ?? "unknown",
    role: task.role ?? task.agentName ?? "resume",
    depth,
    status: "failed",
    model: session.model,
    reasoningEffort: session.reasoningEffort,
    systemPrompt: "",
    messages: [],
    tokenUsage: ZERO_USAGE,
    error,
    updatedAt: deps.clock.now().toISOString(),
  };
}

function createRun(
  task: SubagentTaskInput,
  session: Session,
  definition: AgentDefinition | undefined,
  depth: number,
  deps: SubagentOrchestratorDeps,
): SubagentRun {
  const agentName = definition?.name ?? task.agentName ?? task.role ?? "specialist";
  const role = task.role ?? definition?.description ?? agentName;
  const systemPrompt = task.systemPrompt ?? definition?.systemPrompt ?? "You are a specialized engineering subagent.";
  return {
    id: `sub_${deps.idGenerator.next()}`,
    agentName,
    role,
    depth,
    status: "running",
    model: task.model ?? definition?.model ?? session.model,
    reasoningEffort: task.reasoningEffort ?? definition?.reasoningEffort ?? session.reasoningEffort,
    systemPrompt: buildSystemPrompt(systemPrompt, session.repoRoot, role),
    allowedTools: task.allowedTools ?? definition?.allowedTools,
    messages: [],
    tokenUsage: ZERO_USAGE,
    updatedAt: deps.clock.now().toISOString(),
  };
}

function buildSystemPrompt(basePrompt: string, repoRoot: string, role: string): string {
  return [
    basePrompt.trim(),
    "",
    `Workspace root: ${repoRoot}`,
    `Delegated role: ${role}`,
    "You are a focused subagent. Complete your assigned task concisely and return a clear summary of findings or changes.",
  ].join("\n");
}
