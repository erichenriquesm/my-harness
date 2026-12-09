import type { Message } from "../../core/types.ts";
import type { AgentTurnState, RunAgentTurnDeps, TurnCompleteEvent } from "./types.ts";

export type ModelTurnOutcome = "retry" | "finish" | "execute_tools";

export function applyModelTurn(
  state: AgentTurnState,
  turn: TurnCompleteEvent,
  deps: RunAgentTurnDeps,
): ModelTurnOutcome {
  recordUsage(state, turn, deps);
  state.finalText = turn.content;
  if (hasIncompleteToolCall(turn)) return requestSmallerStep(state, deps);

  appendAssistantMessage(state, turn, deps);
  if (turn.toolCalls.length > 0) return "execute_tools";
  return finishTextResponse(state, turn, deps);
}

function recordUsage(state: AgentTurnState, turn: TurnCompleteEvent, deps: RunAgentTurnDeps): void {
  const usage = turn.usage;
  const previous = state.session.tokenUsage;
  state.session = {
    ...state.session,
    tokenUsage: {
      promptTokens: previous.promptTokens + usage.promptTokens,
      completionTokens: previous.completionTokens + usage.completionTokens,
      totalTokens: previous.totalTokens + usage.totalTokens,
      lastPromptTokens: usage.promptTokens,
    },
    updatedAt: deps.clock.now().toISOString(),
  };
}

function hasIncompleteToolCall(turn: TurnCompleteEvent): boolean {
  return turn.finishReason === "MAX_TOKENS" && Boolean(turn.hasIncompleteToolCall);
}

function requestSmallerStep(state: AgentTurnState, deps: RunAgentTurnDeps): ModelTurnOutcome {
  deps.uiRenderer.onWarning?.("Model output truncated mid-tool-call (MAX_TOKENS); requesting smaller step.");
  state.session = appendUserMessage(
    state.session,
    "Your previous tool call was truncated due to output token limits. Please respond in smaller steps.",
    deps,
  );
  return "retry";
}

function appendAssistantMessage(
  state: AgentTurnState,
  turn: TurnCompleteEvent,
  deps: RunAgentTurnDeps,
): void {
  const message: Message = {
    id: deps.idGenerator.next(),
    role: "assistant",
    content: turn.content,
    toolCalls: turn.toolCalls.length > 0 ? turn.toolCalls : undefined,
    providerMetadata: turn.providerMetadata,
    createdAt: deps.clock.now().toISOString(),
  };
  state.session = { ...state.session, messages: [...state.session.messages, message] };
}

function finishTextResponse(
  state: AgentTurnState,
  turn: TurnCompleteEvent,
  deps: RunAgentTurnDeps,
): ModelTurnOutcome {
  if (turn.finishReason === "MAX_TOKENS") {
    state.truncated = true;
    deps.uiRenderer.onWarning?.("Response truncated due to MAX_TOKENS. Ask to continue if needed.");
  }
  return "finish";
}

function appendUserMessage(session: AgentTurnState["session"], content: string, deps: RunAgentTurnDeps) {
  const message: Message = {
    id: deps.idGenerator.next(),
    role: "user",
    content,
    createdAt: deps.clock.now().toISOString(),
  };
  return { ...session, messages: [...session.messages, message] };
}
