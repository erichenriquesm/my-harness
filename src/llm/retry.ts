import { LlmQuotaExceededError, LlmTransientError } from "../core/errors.ts";
import type {
  JitterDelayInput,
  RetryOptions,
  RetryWaitEvent,
  StreamAttempt,
  StreamAttemptInput,
} from "./types/retry.ts";

export type { RetryOptions, RetryWaitEvent, StreamAttemptInput } from "./types/retry.ts";

const DEFAULT_OPTIONS: RetryOptions = {
  baseMs: 500,
  capMs: 8000,
  maxAttempts: 3,
  maxRetryDelayMs: 65_000,
};

export function extractRetryAfterMs(error: Error): number | undefined {
  const match = /retry\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(ms|s)\b/i.exec(error.message);
  if (!match) return undefined;
  const value = Number.parseFloat(match[1]!);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const unit = match[2]!.toLowerCase();
  return unit === "ms" ? Math.ceil(value) : Math.ceil(value * 1000);
}

function computeFullJitterDelay(input: JitterDelayInput): number {
  const maxDelay = Math.min(input.capMs, input.baseMs * 2 ** input.attempt);
  return Math.floor(input.random() * maxDelay);
}

function waitWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("Aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("Aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Keeps the timeout and caller cancellation attached while the response is read. */
export async function openStreamAttempt<T>(input: StreamAttemptInput<T>): Promise<StreamAttempt<T>> {
  const { timeoutMs, timeoutMessage, signal, operation } = input;
  signal?.throwIfAborted();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(timeoutMessage)), timeoutMs);
  const onExternalAbort = () => controller.abort(signal?.reason);
  const close = () => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onExternalAbort);
    controller.abort();
  };
  signal?.addEventListener("abort", onExternalAbort, { once: true });
  try {
    const stream = await operation(controller.signal);
    controller.signal.throwIfAborted();
    return { stream, signal: controller.signal, close };
  } catch (error) {
    const failure = controller.signal.aborted ? controller.signal.reason : error;
    close();
    throw failure;
  }
}

/**
 * Retries an async operation with exponential backoff + full jitter (or server-hinted delay),
 * yielding `retry_wait` events before sleeping so the UI can report backoff progress.
 */
export async function* withRetryStream<T>(
  operation: () => Promise<T>,
  classifyError: (err: unknown) => Error,
  options: Partial<RetryOptions> = {},
  signal?: AbortSignal,
): AsyncGenerator<RetryWaitEvent, T, void> {
  const cfg = { ...DEFAULT_OPTIONS, ...options };
  const rand = cfg.random ?? Math.random;
  let lastError: Error | undefined;

  for (let attempt = 0; attempt < cfg.maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (rawError) {
      if (signal?.aborted) throw rawError;
      const classified = classifyError(rawError);
      lastError = classified;

      const isRetryable =
        classified instanceof LlmTransientError || classified instanceof LlmQuotaExceededError;
      if (!isRetryable || attempt === cfg.maxAttempts - 1) {
        throw classified;
      }

      const hintedDelay = extractRetryAfterMs(classified);
      const maxDelay = cfg.maxRetryDelayMs ?? 65_000;
      const delay =
        hintedDelay !== undefined
          ? Math.min(maxDelay, hintedDelay + 250)
          : computeFullJitterDelay({ attempt, baseMs: cfg.baseMs, capMs: cfg.capMs, random: rand });

      yield {
        type: "retry_wait",
        attempt: attempt + 1,
        maxAttempts: cfg.maxAttempts,
        delayMs: delay,
        reason: classified.message,
      };
      await waitWithSignal(delay, signal);
    }
  }

  throw lastError ?? new Error("Retry attempts exhausted.");
}

export async function withExponentialBackoff<T>(
  operation: () => Promise<T>,
  classifyError: (err: unknown) => Error,
  options: Partial<RetryOptions> = {},
  signal?: AbortSignal,
): Promise<T> {
  const gen = withRetryStream(operation, classifyError, options, signal);
  while (true) {
    const step = await gen.next();
    if (step.done) return step.value;
  }
}
