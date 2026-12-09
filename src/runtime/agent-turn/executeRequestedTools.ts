import type { Message, Session, TaskPlan } from "../../core/types.ts";
import type {
  CreateRuntimeMetaInput,
  CreateToolMessageInput,
  ExecuteRequestedToolsInput,
  RunAgentTurnDeps,
  RunAgentTurnInput,
  ToolCallRuntimeMeta,
  UpdatePlanInput,
} from "./types/index.ts";
import { refreshSystemMessage } from "./createTurnState.ts";
import { executeToolCall } from "./executeToolCall.ts";

export async function executeRequestedTools(request: ExecuteRequestedToolsInput): Promise<boolean> {
  const { calls, state, input, deps, signal } = request;
  const toolMessages: Message[] = [];
  for (const call of calls) {
    if (signal?.aborted) return true;
    const result = await executeToolCall({
      call,
      session: state.session,
      deps,
      meta: createRuntimeMeta({ state, input, signal }),
      onPlanUpdated: (plan) => updatePlan({ state, plan, input }, deps),
      signal,
    });
    toolMessages.push(createToolMessage({ content: result.output, toolResult: result }, deps));
  }

  state.session = {
    ...state.session,
    messages: [...state.session.messages, ...toolMessages],
    updatedAt: deps.clock.now().toISOString(),
  };
  return false;
}

function createRuntimeMeta(input: CreateRuntimeMetaInput) {
  const { state, input: turnInput, signal } = input;
  return {
    depth: turnInput.depth ?? 0,
    maxDepth: turnInput.maxDepth ?? 1,
    maxConcurrency: turnInput.maxConcurrency ?? 3,
    agentId: turnInput.agentId,
    agentName: turnInput.agentName,
    agentLabel: turnInput.agentLabel,
    parentAgentId: turnInput.parentAgentId,
    getSession: () => state.session,
    updateSession: (updater: (session: Session) => Session) => {
      state.session = updater(state.session);
    },
    runSubagents: createSubagentRunner(input),
    sessionApprovedTools: state.sessionApprovedTools,
  };
}

function createSubagentRunner(input: CreateRuntimeMetaInput): ToolCallRuntimeMeta["runSubagents"] {
  const { state, input: turnInput, signal } = input;
  if (!turnInput.runSubagents) return undefined;
  return (tasks) =>
    turnInput.runSubagents!({
      tasks,
      getSession: () => state.session,
      updateSession: (updater) => {
        state.session = updater(state.session);
      },
      signal,
    });
}

function updatePlan(input: UpdatePlanInput, deps: RunAgentTurnDeps): void {
  const { state, plan, input: turnInput } = input;
  const session = { ...state.session, plan };
  state.session = {
    ...session,
    messages: refreshSystemMessage({ messages: state.session.messages, session, input: turnInput }, deps),
  };
  deps.uiRenderer.onPlanUpdated?.(plan);
}

function createToolMessage(input: CreateToolMessageInput, deps: RunAgentTurnDeps): Message {
  const { content, toolResult } = input;
  return {
    id: deps.idGenerator.next(),
    role: "tool",
    content,
    toolResult,
    createdAt: deps.clock.now().toISOString(),
  };
}
