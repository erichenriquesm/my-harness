import { ContextLengthExceededError } from "../../core/errors.ts";
import type { Session } from "../../core/types.ts";
import { compactContext } from "../compactContext.ts";
import type {
  RequestModelTurnInput,
  RetryCompactedContextInput,
  RunAgentTurnDeps,
  TurnCompleteEvent,
} from "./types/index.ts";
import { streamModelTurn } from "./streamModelTurn.ts";

export async function requestModelTurn(
  input: RequestModelTurnInput,
  deps: RunAgentTurnDeps,
): Promise<{ readonly session: Session; readonly turn: TurnCompleteEvent }> {
  const { session, signal } = input;
  try {
    return { session, turn: await streamModelTurn({ session, signal }, deps) };
  } catch (error) {
    if (!(error instanceof ContextLengthExceededError)) throw error;
    return retryWithCompactedContext({ ...input, originalError: error }, deps);
  }
}

async function retryWithCompactedContext(
  input: RetryCompactedContextInput,
  deps: RunAgentTurnDeps,
): Promise<{ readonly session: Session; readonly turn: TurnCompleteEvent }> {
  const { session, turnInput, signal, originalError } = input;
  const compacted = await compactContext({
    messages: session.messages,
    plan: session.plan,
    model: session.model,
    reasoningEffort: session.reasoningEffort,
    lastPromptTokens: session.tokenUsage.lastPromptTokens,
    contextWindowTokens: turnInput.contextWindowTokens,
    force: true,
  }, deps, signal);
  if (!compacted.compacted) throw originalError;

  const updatedSession = { ...session, messages: compacted.messages };
  const turn = await streamModelTurn({ session: updatedSession, signal }, deps);
  return { session: updatedSession, turn };
}
