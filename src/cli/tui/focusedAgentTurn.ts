import type { Session, SubagentRun } from "../../core/types.ts";
import { runAgentTurn } from "../../runtime/runAgentTurn.ts";
import { ScopedToolRegistry } from "../../tools/scopedToolRegistry.ts";
import { formatContextSummary } from "../replRunner.ts";
import { STYLE } from "./model.ts";
import type { FocusedAgentTurnInput, RunTuiOptions } from "./types/index.ts";

export async function runFocusedAgentTurn(input: FocusedAgentTurnInput): Promise<Session> {
  const { options, agent, session, signal, userPrompt, app } = input;
  const result = await runAgentTurn(
    createAgentTurnInput(options, session, agent, userPrompt),
    { ...options.deps, toolRegistry: createScopedRegistry(options, agent) },
    signal,
  );
  const updatedAgent = updateAgent(agent, result.session, result.finalText, result.aborted, options);
  const updatedSession = await saveAgentUpdate(options, session, updatedAgent);
  displayAgentContext(input, updatedAgent);
  return updatedSession;
}

function createAgentTurnInput(options: RunTuiOptions, session: Session, agent: SubagentRun, userPrompt: string) {
  const subSession: Session = {
    id: session.id,
    repoRoot: session.repoRoot,
    model: agent.model,
    reasoningEffort: agent.reasoningEffort,
    permissionMode: session.permissionMode ?? "ask",
    messages: agent.messages,
    plan: null,
    tokenUsage: agent.tokenUsage,
    updatedAt: agent.updatedAt,
  };
  return {
    session: subSession,
    userPrompt,
    contextWindowTokens: options.contextWindowTokens,
    maxIterations: options.maxIterations,
    systemPromptOverride: agent.systemPrompt,
    depth: agent.depth,
    maxDepth: agent.depth,
    agentId: agent.id,
    agentName: agent.agentName,
    agentLabel: `agent:${agent.agentName} (${agent.id})`,
    parentAgentId: "main",
    disableSessionPersistence: true,
  };
}

function createScopedRegistry(options: RunTuiOptions, agent: SubagentRun): ScopedToolRegistry {
  return new ScopedToolRegistry(options.deps.toolRegistry, {
    allowedTools: agent.allowedTools,
    depth: agent.depth,
    maxDepth: agent.depth,
  });
}

function updateAgent(
  agent: SubagentRun,
  session: Session,
  summary: string,
  aborted: boolean,
  options: RunTuiOptions,
): SubagentRun {
  return {
    ...agent,
    status: aborted ? "aborted" : "completed",
    messages: session.messages,
    tokenUsage: session.tokenUsage,
    summary,
    updatedAt: options.deps.clock.now().toISOString(),
  };
}

async function saveAgentUpdate(
  options: RunTuiOptions,
  session: Session,
  updatedAgent: SubagentRun,
): Promise<Session> {
  const updatedSession: Session = {
    ...session,
    subagents: (session.subagents ?? []).map((agent) => agent.id === updatedAgent.id ? updatedAgent : agent),
    updatedAt: updatedAgent.updatedAt,
  };
  await options.deps.sessionStore.save(updatedSession);
  options.renderer.finishTurn();
  return updatedSession;
}

function displayAgentContext(input: FocusedAgentTurnInput, agent: SubagentRun): void {
  const context = formatContextSummary({
    promptTokens: agent.tokenUsage.lastPromptTokens,
    contextWindowTokens: input.options.contextWindowTokens,
  });
  input.app.transcript.addLine(`[agent:${agent.agentName} context: ${context}]`, STYLE.dim);
  input.app.transcript.addBlank();
  input.app.resetScroll();
  input.app.renderNow();
}
