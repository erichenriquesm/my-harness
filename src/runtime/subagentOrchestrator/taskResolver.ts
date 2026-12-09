import { SUBAGENT_STATUS } from "../../core/types.ts";
import type { AgentDefinition, SubagentRun } from "../../core/types.ts";
import type {
  BuildSubagentPromptInput,
  CreateRunInput,
  FailedRunInput,
  ResolveRunInput,
  ResolveTaskConfigInput,
  ResolvedSubagent,
  SubagentOrchestratorDeps,
} from "./types/index.ts";
import { ZERO_USAGE } from "./types/index.ts";
import { HARNESS_ERROR_CODE } from "../../core/errors.ts";

export function resolveTaskConfig(input: ResolveTaskConfigInput, deps: SubagentOrchestratorDeps): ResolvedSubagent {
  const { task, parentSession, nextDepth } = input;
  if (task.resumeSubagentId) return resolveExistingRun({ task, session: parentSession, depth: nextDepth }, deps);

  const definitions: readonly AgentDefinition[] = parentSession.agentDefinitions ?? [];
  const definition = task.agentName ? definitions.find((item) => item.name === task.agentName) : undefined;
  if (task.agentName && !definition && !task.systemPrompt) {
    return createFailedRun({ task, session: parentSession, depth: nextDepth }, deps);
  }

  return { run: createRun({ task, session: parentSession, definition, depth: nextDepth }, deps) };
}

function resolveExistingRun(input: ResolveRunInput, deps: SubagentOrchestratorDeps): ResolvedSubagent {
  const { task, session, depth } = input;
  const existing = session.subagents?.find((run) => run.id === task.resumeSubagentId);
  if (existing) return { run: { ...existing, status: SUBAGENT_STATUS.RUNNING } };
  const error = `${HARNESS_ERROR_CODE.SUBAGENT_NOT_FOUND}: Subagent "${task.resumeSubagentId}" not found.`;
  const run = failedRun({ id: task.resumeSubagentId!, task, session, depth, error }, deps);
  return { run: { ...run, role: task.role ?? "resume" }, error };
}

function createFailedRun(input: ResolveRunInput, deps: SubagentOrchestratorDeps): ResolvedSubagent {
  const { task, session, depth } = input;
  const error = `Agent definition "${task.agentName}" not found. Call defineAgent first or provide systemPrompt.`;
  const run = failedRun({ id: `sub_${deps.idGenerator.next()}`, task, session, depth, error }, deps);
  return { run, error };
}

function failedRun(input: FailedRunInput, deps: SubagentOrchestratorDeps): SubagentRun {
  const { id, task, session, depth, error } = input;
  return {
    id,
    agentName: task.agentName ?? "unknown",
    role: task.role ?? task.agentName ?? "resume",
    depth,
    status: SUBAGENT_STATUS.FAILED,
    model: session.model,
    reasoningEffort: session.reasoningEffort,
    systemPrompt: "",
    messages: [],
    tokenUsage: ZERO_USAGE,
    error,
    updatedAt: deps.clock.now().toISOString(),
  };
}

function createRun(input: CreateRunInput, deps: SubagentOrchestratorDeps): SubagentRun {
  const { task, session, definition, depth } = input;
  const agentName = definition?.name ?? task.agentName ?? task.role ?? "specialist";
  const role = task.role ?? definition?.description ?? agentName;
  const systemPrompt = task.systemPrompt ?? definition?.systemPrompt ?? "You are a specialized engineering subagent.";
  return {
    id: `sub_${deps.idGenerator.next()}`,
    agentName,
    role,
    depth,
    status: SUBAGENT_STATUS.RUNNING,
    model: task.model ?? definition?.model ?? session.model,
    reasoningEffort: task.reasoningEffort ?? definition?.reasoningEffort ?? session.reasoningEffort,
    systemPrompt: buildSystemPrompt({ basePrompt: systemPrompt, repoRoot: session.repoRoot, role }),
    allowedTools: task.allowedTools ?? definition?.allowedTools,
    messages: [],
    tokenUsage: ZERO_USAGE,
    updatedAt: deps.clock.now().toISOString(),
  };
}

function buildSystemPrompt(input: BuildSubagentPromptInput): string {
  const { basePrompt, repoRoot, role } = input;
  return [
    basePrompt.trim(),
    "",
    `Workspace root: ${repoRoot}`,
    `Delegated role: ${role}`,
    "You are a focused subagent. Complete your assigned task concisely and return a clear summary of findings or changes.",
  ].join("\n");
}
