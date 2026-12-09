import type { LlmStreamEvent, LlmTurnInput } from "../../core/types.ts";

export interface LlmProvider {
  streamTurn(input: LlmTurnInput, signal?: AbortSignal): AsyncIterable<LlmStreamEvent>;
}
