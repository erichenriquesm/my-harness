import type { TaskPlan, ToolResult } from "../../core/types.ts";
import type { UiRenderer } from "../../runtime/contracts.ts";
import type { TuiApp } from "./app.ts";
import { STYLE } from "./model.ts";

export class TuiRenderer implements UiRenderer {
  constructor(private readonly app: TuiApp) {}

  onThinkingStart(): void {
    this.app.transcript.flushStream();
    this.app.setBusy("Thinking...");
  }

  onRetry(attempt: number, maxAttempts: number, delayMs: number, reason: string): void {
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

  onSubagentStart(subagentId: string, agentName: string, role: string): void {
    this.app.transcript.addSubagentStart(subagentId, agentName, role);
    this.app.renderNow();
  }

  onSubagentProgress(subagentId: string, agentName: string, message: string): void {
    this.app.transcript.addSubagentProgress(subagentId, agentName, message);
    this.app.requestRender();
  }

  onSubagentEnd(subagentId: string, agentName: string, status: string, durationMs: number): void {
    this.app.transcript.addSubagentEnd(subagentId, agentName, status, durationMs);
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

  renderStatusBar(
    model: string,
    reasoning: string,
    permissionMode: string,
    tokenUsage: { lastPromptTokens: number; totalTokens: number },
    contextWindowTokens: number,
  ): void {
    this.app.setStatus({
      model,
      reasoning,
      permissionMode,
      lastPromptTokens: tokenUsage.lastPromptTokens,
      totalTokens: tokenUsage.totalTokens,
      contextWindowTokens,
    });
  }
}
