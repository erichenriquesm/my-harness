import {
  ContextLengthExceededError,
  HarnessError,
  LlmQuotaExceededError,
  LlmTransientError,
} from "../core/errors.ts";

export class HttpStatusError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function classifyHttpLlmError(error: unknown): Error {
  if (error instanceof HarnessError) return error;

  const status = error instanceof HttpStatusError ? error.status : undefined;
  const message = error instanceof Error ? error.message : String(error);

  if (status === 429) return new LlmQuotaExceededError(message);
  if (isContextLengthFailure(status, message)) return new ContextLengthExceededError(message);
  if (isTransientFailure(status, message)) return new LlmTransientError(message, status, { cause: error });
  if (error instanceof Error) return error;
  return new Error(message);
}

function isContextLengthFailure(status: number | undefined, message: string): boolean {
  return status === 400 && /(token|context|length|maximum context|too many tokens)/i.test(message);
}

function isTransientFailure(status: number | undefined, message: string): boolean {
  return (status !== undefined && status >= 500) || /(ECONNRESET|ETIMEDOUT|fetch failed|network)/i.test(message);
}
