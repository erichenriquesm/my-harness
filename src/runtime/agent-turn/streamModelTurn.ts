import type { LlmStreamEvent, Session } from "../../core/types.ts";
import type { RunAgentTurnDeps, StreamModelTurnInput, TurnCompleteEvent } from "./types/index.ts";

export async function streamModelTurn(
  input: StreamModelTurnInput,
  deps: RunAgentTurnDeps,
): Promise<TurnCompleteEvent> {
  const { session, signal } = input;
  deps.uiRenderer.onThinkingStart?.();
  let completed: TurnCompleteEvent | undefined;

  for await (const event of deps.llmProvider.streamTurn(createRequest(session, deps), signal)) {
    renderEvent(event, deps);
    if (event.type === "turn_complete") completed = event;
  }

  if (!completed) throw new Error("LLM stream ended without a turn_complete event.");
  return completed;
}

function createRequest(session: Session, deps: RunAgentTurnDeps) {
  return {
    model: session.model,
    reasoningEffort: session.reasoningEffort,
    messages: session.messages,
    tools: deps.toolRegistry.getDefinitions(),
    includeThoughts: session.reasoningEffort !== "off",
  };
}

function renderEvent(
  event: LlmStreamEvent,
  deps: RunAgentTurnDeps,
): void {
  if (event.type === "retry_wait") {
    deps.uiRenderer.onRetry?.({
      attempt: event.attempt,
      maxAttempts: event.maxAttempts,
      delayMs: event.delayMs,
      reason: event.reason,
    });
    return;
  }
  if (event.type === "thought_delta") {
    deps.uiRenderer.onThoughtDelta?.(event.text);
    return;
  }
  if (event.type === "text_delta") deps.uiRenderer.onTextDelta(event.text);
}
