import type { TaskPlan, ToolResult } from "../../core/types.ts";

export interface UiRenderer {
  onThinkingStart?(): void;
  onRetry?(attempt: number, maxAttempts: number, delayMs: number, reason: string): void;
  onThoughtDelta?(text: string): void;
  onTextDelta(text: string): void;
  onToolStart?(toolName: string, args: Record<string, unknown>): void;
  onToolResult?(result: ToolResult): void;
  onPlanUpdated?(plan: TaskPlan): void;
  onWarning?(message: string): void;
  onSubagentStart?(subagentId: string, agentName: string, role: string): void;
  onSubagentProgress?(subagentId: string, agentName: string, message: string): void;
  onSubagentEnd?(subagentId: string, agentName: string, status: string, durationMs: number): void;
}
