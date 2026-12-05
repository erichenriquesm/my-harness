import { LlmQuotaExceededError, LlmTransientError } from "../../core/errors.ts";

export interface RetryOptions {
  readonly baseMs: number;
  readonly capMs: number;
  readonly maxAttempts: number;
  readonly random?: () => number;
}

const DEFAULT_OPTIONS: RetryOptions = {
  baseMs: 500,
  capMs: 8000,
  maxAttempts: 3,
};

function computeFullJitterDelay(attempt: number, baseMs: number, capMs: number, random: () => number): number {
  const maxDelay = Math.min(capMs, baseMs * 2 ** attempt);
  return Math.floor(random() * maxDelay);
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

export async function withExponentialBackoff<T>(
  operation: () => Promise<T>,
  classifyError: (err: unknown) => Error,
  options: Partial<RetryOptions> = {},
  signal?: AbortSignal,
): Promise<T> {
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

      const delay = computeFullJitterDelay(attempt, cfg.baseMs, cfg.capMs, rand);
      await waitWithSignal(delay, signal);
    }
  }

  throw lastError ?? new Error("Retry attempts exhausted.");
}
