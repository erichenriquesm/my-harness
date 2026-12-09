export interface SseEvent {
  readonly event?: string;
  readonly data: string;
}

export interface SseParserState {
  currentEvent?: string;
  dataLines: string[];
}
