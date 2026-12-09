import type { LlmStreamEvent } from "../../core/types.ts";

export type RetryWaitEvent = Extract<LlmStreamEvent, { readonly type: "retry_wait" }>;

export interface RetryOptions {
  readonly baseMs: number;
  readonly capMs: number;
  readonly maxAttempts: number;
  readonly maxRetryDelayMs?: number;
  readonly random?: () => number;
}

export interface StreamAttemptInput<T> {
  readonly timeoutMs: number;
  readonly timeoutMessage: string;
  readonly signal?: AbortSignal;
  readonly operation: (attemptSignal: AbortSignal) => Promise<T>;
}

export interface JitterDelayInput {
  readonly attempt: number;
  readonly baseMs: number;
  readonly capMs: number;
  readonly random: () => number;
}

export interface StreamAttempt<T> {
  readonly stream: T;
  readonly signal: AbortSignal;
  close(): void;
}
