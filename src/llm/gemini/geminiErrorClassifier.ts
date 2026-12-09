import {
  ContextLengthExceededError,
  HARNESS_ERROR_CODE,
  HarnessError,
  LlmQuotaExceededError,
  LlmTransientError,
} from "../../core/errors.ts";

export function classifyGeminiError(error: unknown): Error {
  if (error instanceof HarnessError) return error;

  const rawMessage = errorMessage(error);
  const message = extractCleanErrorMessage(rawMessage);
  const status = errorStatus(error);

  if (status === 402) return new HarnessError(HARNESS_ERROR_CODE.LLM_QUOTA_EXCEEDED, message);
  if (isQuotaError(status, message)) return new LlmQuotaExceededError(message);
  if (isContextLengthError(status, message)) return new ContextLengthExceededError(message);
  if (isTransientError(status, message)) return new LlmTransientError(message, status, { cause: error });
  if (error instanceof Error) return new Error(message, { cause: error });
  return new Error(message);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

function errorStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("status" in error)) return undefined;
  const status = (error as { status: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

function extractCleanErrorMessage(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return trimmed;
  try {
    const parsed = JSON.parse(trimmed) as { error?: { message?: unknown } };
    const inner = parsed.error?.message;
    return typeof inner === "string" && inner.trim().length > 0
      ? extractCleanErrorMessage(inner)
      : trimmed;
  } catch {
    return trimmed;
  }
}

function isQuotaError(status: number | undefined, message: string): boolean {
  return status === 429 || /RESOURCE_EXHAUSTED|429|exceeded your current quota|quota/i.test(message);
}

function isContextLengthError(status: number | undefined, message: string): boolean {
  return status === 400 && /(token|context|length|exceeds the maximum|too many tokens)/i.test(message);
}

function isTransientError(status: number | undefined, message: string): boolean {
  return (status !== undefined && status >= 500) || /(ECONNRESET|ETIMEDOUT|fetch failed|network|503|502|504)/i.test(message);
}
