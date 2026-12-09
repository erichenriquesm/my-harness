import type { TaskPlan, ToolResult } from "../../core/types.ts";
import type { RetryNotice, SubagentEnded, SubagentProgress, SubagentStarted, UiRenderer } from "../../runtime/contracts.ts";
import type { TuiApp } from "./app.ts";
import { STYLE, type StatusState } from "./model.ts";

export class TuiRenderer implements UiRenderer {
  constructor(private readonly app: TuiApp) {}

  onThinkingStart(): void {
    this.app.transcript.flushStream();
    this.app.setBusy("Thinking...");
  }

  onRetry(notice: RetryNotice): void {
    const { attempt, maxAttempts, delayMs, reason } = notice;
    const wait = delayMs >= 1000 ? `${(delayMs / 1000).toFixed(1)}s` : `${delayMs}ms`;
    const compact = reason.replace(/\s+/g, " ").trim();
    const short = compact.length > 120 ? `${compact.slice(0, 117)}...` : compact;
    this.app.transcript.addLine(`⏳ retry ${attempt}/${maxAttempts} in ${wait} · ${short}`, STYLE.warn);
    this.app.setBusy(`Retrying in ${wait}...`);
    this.app.renderNow();
  }

  onThoughtDelta(text: string): void {
    this.app.transcript.appendThought(text);
    this.app.setBusy("Thinking...");
    this.app.requestRender();
  }

  onTextDelta(text: string): void {
    this.app.transcript.appendAssistant(text);
    this.app.setBusy("Responding...");
    this.app.requestRender();
  }

  onToolStart(toolName: string, args: Record<string, unknown>): void {
    this.app.transcript.addToolStart(toolName, args);
    this.app.setBusy(`Running ${toolName}...`);
  }

  onToolResult(result: ToolResult): void {
    this.app.transcript.addToolResult(result);
    this.app.setBusy("Thinking...");
  }

  onPlanUpdated(plan: TaskPlan): void {
    this.app.transcript.addPlan(plan);
    this.app.renderNow();
  }

  onWarning(message: string): void {
    this.app.transcript.addWarning(message);
    this.app.renderNow();
  }

  onSubagentStart(started: SubagentStarted): void {
    const { subagentId, agentName, role } = started;
    this.app.transcript.addSubagentStart(started);
    this.app.renderNow();
  }

  onSubagentProgress(progress: SubagentProgress): void {
    const { subagentId, agentName, message } = progress;
    this.app.transcript.addSubagentProgress(progress);
    this.app.requestRender();
  }

  onSubagentEnd(ended: SubagentEnded): void {
    const { subagentId, agentName, status, durationMs } = ended;
    this.app.transcript.addSubagentEnd(ended);
    this.app.renderNow();
  }

  finishTurn(): void {
    this.app.transcript.flushStream();
    this.app.setBusy(undefined);
    this.app.renderNow();
  }

  clearTransient(): void {
    // The busy spinner is owned by TuiApp#setBusy.
  }

  renderStatusBar(status: StatusState): void {
    this.app.setStatus(status);
  }
}
