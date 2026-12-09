import type { LlmStreamEvent, Message, Session } from "../../core/types.ts";
import type { RunAgentTurnDeps, TurnCompleteEvent } from "./types.ts";

export async function streamModelTurn(
  session: Session,
  messages: readonly Message[],
  deps: RunAgentTurnDeps,
  signal?: AbortSignal,
): Promise<TurnCompleteEvent> {
  deps.uiRenderer.onThinkingStart?.();
  let completed: TurnCompleteEvent | undefined;

  for await (const event of deps.llmProvider.streamTurn(createRequest(session, messages, deps), signal)) {
    renderEvent(event, deps);
    if (event.type === "turn_complete") completed = event;
  }

  if (!completed) throw new Error("LLM stream ended without a turn_complete event.");
  return completed;
}

function createRequest(session: Session, messages: readonly Message[], deps: RunAgentTurnDeps) {
  return {
    model: session.model,
    reasoningEffort: session.reasoningEffort,
    messages,
    tools: deps.toolRegistry.getDefinitions(),
    includeThoughts: session.reasoningEffort !== "off",
  };
}

function renderEvent(
  event: LlmStreamEvent,
  deps: RunAgentTurnDeps,
): void {
  if (event.type === "retry_wait") {
    deps.uiRenderer.onRetry?.(event.attempt, event.maxAttempts, event.delayMs, event.reason);
    return;
  }
  if (event.type === "thought_delta") {
    deps.uiRenderer.onThoughtDelta?.(event.text);
    return;
  }
  if (event.type === "text_delta") deps.uiRenderer.onTextDelta(event.text);
}
