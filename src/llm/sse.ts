import {
  ContextLengthExceededError,
  HarnessError,
  LlmQuotaExceededError,
  LlmTransientError,
} from "../core/errors.ts";

export interface SseEvent {
  readonly event?: string;
  readonly data: string;
}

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

  if (status === 429) {
    return new LlmQuotaExceededError(message);
  }
  if (status === 400 && /(token|context|length|maximum context|too many tokens)/i.test(message)) {
    return new ContextLengthExceededError(message);
  }
  if ((status !== undefined && status >= 500) || /(ECONNRESET|ETIMEDOUT|fetch failed|network)/i.test(message)) {
    return new LlmTransientError(message, status, { cause: error });
  }
  if (error instanceof Error) return error;
  return new Error(message);
}

export async function* parseSseStream(body: ReadableStream<Uint8Array>): AsyncIterable<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent: string | undefined;
  let dataLines: string[] = [];

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (line.length === 0) {
          if (dataLines.length > 0) {
            yield { event: currentEvent, data: dataLines.join("\n") };
            currentEvent = undefined;
            dataLines = [];
          }
          continue;
        }

        if (line.startsWith(":")) continue;
        if (line.startsWith("event:")) {
          currentEvent = line.slice(6).trim();
          continue;
        }
        if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
    }

    if (dataLines.length > 0) {
      yield { event: currentEvent, data: dataLines.join("\n") };
    }
  } finally {
    reader.releaseLock();
  }
}
