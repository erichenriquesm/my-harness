import { SSE_PROTOCOL } from "./protocolConstants.ts";
import type { SseEvent, SseParserState } from "./types/streaming.ts";

export type { SseEvent } from "./types/streaming.ts";

export async function* parseSseStream(body: ReadableStream<Uint8Array>): AsyncIterable<SseEvent> {
  const state: SseParserState = { dataLines: [] };

  for await (const line of readSseLines(body)) {
    const event = parseSseLine(line, state);
    if (event) yield event;
  }
  const finalEvent = takeEvent(state);
  if (finalEvent) yield finalEvent;
}

async function* readSseLines(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      yield* lines;
    }
  } finally {
    reader.releaseLock();
  }
}

function parseSseLine(line: string, state: SseParserState): SseEvent | undefined {
  if (line.length === 0) return takeEvent(state);
  if (line.startsWith(SSE_PROTOCOL.commentPrefix)) return undefined;
  if (line.startsWith(SSE_PROTOCOL.eventFieldPrefix)) {
    state.currentEvent = line.slice(SSE_PROTOCOL.eventFieldPrefix.length).trim();
    return undefined;
  }
  if (line.startsWith(SSE_PROTOCOL.dataFieldPrefix)) {
    state.dataLines.push(line.slice(SSE_PROTOCOL.dataFieldPrefix.length).trimStart());
  }
  return undefined;
}

function takeEvent(state: SseParserState): SseEvent | undefined {
  if (state.dataLines.length === 0) return undefined;
  const event = { event: state.currentEvent, data: state.dataLines.join("\n") };
  state.currentEvent = undefined;
  state.dataLines = [];
  return event;
}
