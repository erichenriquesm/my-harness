export interface SseEvent {
  readonly event?: string;
  readonly data: string;
}
