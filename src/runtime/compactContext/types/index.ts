import type { Message, ReasoningEffort, TaskPlan } from "../../../core/types.ts";
import type { Clock, IdGenerator, LlmProvider } from "../../contracts.ts";

export interface CompactContextInput {
  readonly messages: readonly Message[];
  readonly plan: TaskPlan | null;
  readonly model: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly lastPromptTokens: number;
  readonly contextWindowTokens: number;
  readonly force?: boolean;
}

export interface CompactContextDeps {
  readonly llmProvider: LlmProvider;
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
}

export interface CompactContextResult {
  readonly compacted: boolean;
  readonly messages: readonly Message[];
  readonly summaryText?: string;
}

export interface ContextUsageInput {
  readonly lastPromptTokens: number;
  readonly contextWindowTokens: number;
}

export interface SummarizeMessagesInput {
  readonly messages: readonly Message[];
  readonly input: CompactContextInput;
  readonly deps: CompactContextDeps;
  readonly signal?: AbortSignal;
}
