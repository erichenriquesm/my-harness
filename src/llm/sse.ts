import { SSE_PROTOCOL } from "./protocolConstants.ts";
import type { SseEvent } from "./types/streaming.ts";

export type { SseEvent } from "./types/streaming.ts";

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

        if (line.startsWith(SSE_PROTOCOL.commentPrefix)) continue;
        if (line.startsWith(SSE_PROTOCOL.eventFieldPrefix)) {
          currentEvent = line.slice(SSE_PROTOCOL.eventFieldPrefix.length).trim();
          continue;
        }
        if (line.startsWith(SSE_PROTOCOL.dataFieldPrefix)) {
          dataLines.push(line.slice(SSE_PROTOCOL.dataFieldPrefix.length).trimStart());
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
