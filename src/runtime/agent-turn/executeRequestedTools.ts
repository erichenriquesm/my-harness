import type { Message, Session, TaskPlan, ToolCall } from "../../core/types.ts";
import type { AgentTurnState, RunAgentTurnDeps, RunAgentTurnInput } from "./types.ts";
import { refreshSystemMessage } from "./createTurnState.ts";
import { executeToolCall } from "./executeToolCall.ts";

export async function executeRequestedTools(
  calls: readonly ToolCall[],
  state: AgentTurnState,
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
  signal?: AbortSignal,
): Promise<boolean> {
  const toolMessages: Message[] = [];
  for (const call of calls) {
    if (signal?.aborted) return true;
    const result = await executeToolCall(
      call,
      state.session,
      deps,
      createRuntimeMeta(state, input, signal),
      (plan) => updatePlan(state, plan, input, deps),
      signal,
    );
    toolMessages.push(createToolMessage(result.output, result, deps));
  }

  state.session = {
    ...state.session,
    messages: [...state.session.messages, ...toolMessages],
    updatedAt: deps.clock.now().toISOString(),
  };
  return false;
}

function createRuntimeMeta(
  state: AgentTurnState,
  input: RunAgentTurnInput,
  signal?: AbortSignal,
) {
  return {
    depth: input.depth ?? 0,
    maxDepth: input.maxDepth ?? 1,
    maxConcurrency: input.maxConcurrency ?? 3,
    agentId: input.agentId,
    agentName: input.agentName,
    agentLabel: input.agentLabel,
    parentAgentId: input.parentAgentId,
    getSession: () => state.session,
    updateSession: (updater: (session: Session) => Session) => {
      state.session = updater(state.session);
    },
    runSubagents: input.runSubagents
      ? (tasks: Parameters<NonNullable<typeof input.runSubagents>>[0]) =>
          input.runSubagents!(
            tasks,
            () => state.session,
            (updater) => {
              state.session = updater(state.session);
            },
            signal,
          )
      : undefined,
    sessionApprovedTools: state.sessionApprovedTools,
  };
}

function updatePlan(
  state: AgentTurnState,
  plan: TaskPlan,
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
): void {
  const session = { ...state.session, plan };
  state.session = {
    ...session,
    messages: refreshSystemMessage(state.session.messages, session, input, deps),
  };
  deps.uiRenderer.onPlanUpdated?.(plan);
}

function createToolMessage(content: string, toolResult: Message["toolResult"], deps: RunAgentTurnDeps): Message {
  return {
    id: deps.idGenerator.next(),
    role: "tool",
    content,
    toolResult,
    createdAt: deps.clock.now().toISOString(),
  };
}
