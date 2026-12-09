export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly args: Record<string, unknown>;
}

export interface ToolResult {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly ok: boolean;
  readonly output: string;
  readonly diff?: string;
}
