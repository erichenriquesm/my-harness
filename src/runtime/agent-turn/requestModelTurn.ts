import { ContextLengthExceededError } from "../../core/errors.ts";
import type { Session } from "../../core/types.ts";
import { compactContext } from "../compactContext.ts";
import type { RunAgentTurnDeps, RunAgentTurnInput, TurnCompleteEvent } from "./types.ts";
import { streamModelTurn } from "./streamModelTurn.ts";

export async function requestModelTurn(
  session: Session,
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
  signal?: AbortSignal,
): Promise<{ readonly session: Session; readonly turn: TurnCompleteEvent }> {
  try {
    return { session, turn: await streamModelTurn(session, session.messages, deps, signal) };
  } catch (error) {
    if (!(error instanceof ContextLengthExceededError)) throw error;
    return retryWithCompactedContext(session, input, deps, signal, error);
  }
}

async function retryWithCompactedContext(
  session: Session,
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
  signal: AbortSignal | undefined,
  originalError: ContextLengthExceededError,
): Promise<{ readonly session: Session; readonly turn: TurnCompleteEvent }> {
  const compacted = await compactContext({
    messages: session.messages,
    plan: session.plan,
    model: session.model,
    reasoningEffort: session.reasoningEffort,
    lastPromptTokens: session.tokenUsage.lastPromptTokens,
    contextWindowTokens: input.contextWindowTokens,
    force: true,
  }, deps, signal);
  if (!compacted.compacted) throw originalError;

  const updatedSession = { ...session, messages: compacted.messages };
  const turn = await streamModelTurn(updatedSession, updatedSession.messages, deps, signal);
  return { session: updatedSession, turn };
}
