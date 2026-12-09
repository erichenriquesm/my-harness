import type { SubagentRun, TaskPlan, ToolResult } from "../../core/types.ts";

export interface RetryNotice {
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly delayMs: number;
  readonly reason: string;
}

export interface SubagentStarted {
  readonly subagentId: string;
  readonly agentName: string;
  readonly role: string;
}

export interface SubagentProgress {
  readonly subagentId: string;
  readonly agentName: string;
  readonly message: string;
}

export interface SubagentEnded {
  readonly subagentId: string;
  readonly agentName: string;
  readonly status: SubagentRun["status"];
  readonly durationMs: number;
}

export interface UiRenderer {
  onThinkingStart?(): void;
  onRetry?(notice: RetryNotice): void;
  onThoughtDelta?(text: string): void;
  onTextDelta(text: string): void;
  onToolStart?(toolName: string, args: Record<string, unknown>): void;
  onToolResult?(result: ToolResult): void;
  onPlanUpdated?(plan: TaskPlan): void;
  onWarning?(message: string): void;
  onSubagentStart?(started: SubagentStarted): void;
  onSubagentProgress?(progress: SubagentProgress): void;
  onSubagentEnd?(ended: SubagentEnded): void;
}
