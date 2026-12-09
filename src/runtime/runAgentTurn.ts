import { MaxIterationsReachedError } from "../core/errors.ts";
import { applyModelTurn } from "./agent-turn/applyModelTurn.ts";
import { compactTurnContext } from "./agent-turn/compactTurnContext.ts";
import { createTurnState } from "./agent-turn/createTurnState.ts";
import { executeRequestedTools } from "./agent-turn/executeRequestedTools.ts";
import { requestModelTurn } from "./agent-turn/requestModelTurn.ts";
import type {
  FinishAgentTurnInput,
  RunAgentTurnDeps,
  RunAgentTurnInput,
  RunAgentTurnResult,
  RunAgentTurnIterationInput,
  ExecuteTurnToolsInput,
  RequestAgentTurnInput,
  SaveAgentTurnInput,
} from "./agent-turn/types/index.ts";

export type { RunAgentTurnDeps, RunAgentTurnInput, RunAgentTurnResult, RunSubagentsInput } from "./agent-turn/types/index.ts";

export async function runAgentTurn(
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
  signal?: AbortSignal,
): Promise<RunAgentTurnResult> {
  const state = createTurnState(input, deps);
  for (let iteration = 0; iteration < input.maxIterations; iteration++) {
    const result = await runIteration({ state, input, deps, signal });
    if (result) return result;
  }

  await saveSession({ state, input }, deps);
  throw new MaxIterationsReachedError(input.maxIterations);
}

async function runIteration(request: RunAgentTurnIterationInput): Promise<RunAgentTurnResult | undefined> {
  const { state, input, deps, signal } = request;
  if (signal?.aborted) return finish({ state, input, aborted: true }, deps);
  state.session = await compactTurnContext({ session: state.session, turnInput: input, signal }, deps);
  const response = await requestTurn({ state, input, signal }, deps);
  if (response.aborted) return finish({ state, input, aborted: true }, deps);

  const outcome = applyModelTurn(state, response.turn, deps);
  if (outcome === "retry") return undefined;
  if (outcome === "finish") return finish({ state, input, aborted: false }, deps);
  return executeToolsOrFinish({ state, input, deps, calls: response.turn.toolCalls, signal });
}

async function executeToolsOrFinish(request: ExecuteTurnToolsInput): Promise<RunAgentTurnResult | undefined> {
  const { calls, state, input, deps, signal } = request;
  const aborted = await executeRequestedTools({ calls, state, input, deps, signal });
  return aborted ? finish({ state, input, aborted: true }, deps) : undefined;
}

async function requestTurn(
  request: RequestAgentTurnInput,
  deps: RunAgentTurnDeps,
) {
  const { state, input, signal } = request;
  try {
    const response = await requestModelTurn({ session: state.session, turnInput: input, signal }, deps);
    state.session = response.session;
    return { aborted: false as const, turn: response.turn };
  } catch (error) {
    if (signal?.aborted) return { aborted: true as const };
    await saveSession({ state, input }, deps);
    throw error;
  }
}

async function finish(
  request: FinishAgentTurnInput,
  deps: RunAgentTurnDeps,
): Promise<RunAgentTurnResult> {
  const { state, input, aborted } = request;
  await saveSession({ state, input }, deps);
  return {
    session: state.session,
    finalText: state.finalText,
    aborted,
    truncated: state.truncated,
  };
}

async function saveSession(
  input: SaveAgentTurnInput,
  deps: RunAgentTurnDeps,
): Promise<void> {
  const { state, input: turnInput } = input;
  if (turnInput.disableSessionPersistence) return;
  await deps.sessionStore.save(state.session);
}
