import { MaxIterationsReachedError } from "../core/errors.ts";
import { applyModelTurn } from "./agent-turn/applyModelTurn.ts";
import { compactTurnContext } from "./agent-turn/compactTurnContext.ts";
import { createTurnState } from "./agent-turn/createTurnState.ts";
import { executeRequestedTools } from "./agent-turn/executeRequestedTools.ts";
import { requestModelTurn } from "./agent-turn/requestModelTurn.ts";
import type {
  AgentTurnState,
  RunAgentTurnDeps,
  RunAgentTurnInput,
  RunAgentTurnResult,
} from "./agent-turn/types.ts";

export type { RunAgentTurnDeps, RunAgentTurnInput, RunAgentTurnResult } from "./agent-turn/types.ts";

export async function runAgentTurn(
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
  signal?: AbortSignal,
): Promise<RunAgentTurnResult> {
  const state = createTurnState(input, deps);
  for (let iteration = 0; iteration < input.maxIterations; iteration++) {
    if (signal?.aborted) return finish(state, input, deps, true);
    state.session = await compactTurnContext(state.session, input, deps, signal);

    const response = await requestTurn(state, input, deps, signal);
    if (response.aborted) return finish(state, input, deps, true);

    const outcome = applyModelTurn(state, response.turn, deps);
    if (outcome === "retry") continue;
    if (outcome === "finish") return finish(state, input, deps, false);

    const aborted = await executeRequestedTools(response.turn.toolCalls, state, input, deps, signal);
    if (aborted) return finish(state, input, deps, true);
  }

  await saveSession(state, input, deps);
  throw new MaxIterationsReachedError(input.maxIterations);
}

async function requestTurn(
  state: AgentTurnState,
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
  signal?: AbortSignal,
) {
  try {
    const response = await requestModelTurn(state.session, input, deps, signal);
    state.session = response.session;
    return { aborted: false as const, turn: response.turn };
  } catch (error) {
    if (signal?.aborted) return { aborted: true as const };
    await saveSession(state, input, deps);
    throw error;
  }
}

async function finish(
  state: AgentTurnState,
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
  aborted: boolean,
): Promise<RunAgentTurnResult> {
  await saveSession(state, input, deps);
  return {
    session: state.session,
    finalText: state.finalText,
    aborted,
    truncated: state.truncated,
  };
}

async function saveSession(
  state: AgentTurnState,
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
): Promise<void> {
  if (input.disableSessionPersistence) return;
  await deps.sessionStore.save(state.session);
}
