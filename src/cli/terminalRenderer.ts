import { SGR_DIM, SGR_YELLOW, SGR_BOLD_GREEN, SGR_BOLD_MAGENTA, SGR_BOLD_CYAN, SGR_GREEN, SGR_RED, SGR_BOLD_WHITE, SGR_CYAN, CLEAR_CURRENT_LINE, styleText } from "./terminalSequences.ts";
import type { TaskPlan, ToolResult } from "../core/types.ts";
import type { RetryNotice, SubagentEnded, SubagentProgress, SubagentStarted, UiRenderer } from "../runtime/contracts.ts";
import { highlightCodeBlock } from "./syntaxHighlighter.ts";
import type { StatusState } from "./tui/model.ts";
import type { TerminalRendererOptions } from "./types/index.ts";
export type { TerminalRendererOptions } from "./types/index.ts";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;

export class TerminalRenderer implements UiRenderer {
  private readonly stdout: NodeJS.WriteStream;
  private readonly stderr: NodeJS.WriteStream;
  private readonly useColor: boolean;
  private readonly isTTY: boolean;
  private wroteThoughtHeader = false;
  private wroteTextInTurn = false;
  private hasTransientLine = false;
  private spinnerTimer: ReturnType<typeof setInterval> | null = null;
  private spinnerIndex = 0;

  constructor(options: TerminalRendererOptions = {}) {
    this.stdout = options.stdout ?? process.stdout;
    this.stderr = options.stderr ?? process.stderr;
    this.useColor = !(options.noColor ?? Boolean(process.env.NO_COLOR));
    this.isTTY = options.isTTY ?? Boolean((this.stdout as { isTTY?: boolean }).isTTY);
  }

  private color(code: string, text: string): string {
    return this.useColor ? styleText(code, text) : text;
  }

  private startTransient(label: string): void {
    this.clearTransient();
    if (!this.isTTY) return;

    this.hasTransientLine = true;
    this.spinnerIndex = 0;

    const renderFrame = () => {
      const frame = SPINNER_FRAMES[this.spinnerIndex % SPINNER_FRAMES.length] ?? "⠋";
      this.spinnerIndex += 1;
      this.stdout.write(`\r${CLEAR_CURRENT_LINE}${this.color(SGR_DIM, `${frame} ${label}`)}`);
    };

    renderFrame();
    this.spinnerTimer = setInterval(renderFrame, 80);
  }

  clearTransient(): void {
    if (this.spinnerTimer) {
      clearInterval(this.spinnerTimer);
      this.spinnerTimer = null;
    }
    if (this.hasTransientLine) {
      this.stdout.write(`\r${CLEAR_CURRENT_LINE}`);
      this.hasTransientLine = false;
    }
  }

  onThinkingStart(): void {
    this.wroteThoughtHeader = false;
    this.wroteTextInTurn = false;
    this.startTransient("Thinking...");
  }

  onRetry(notice: RetryNotice): void {
    const { attempt, maxAttempts, delayMs, reason } = notice;
    this.clearTransient();
    const waitLabel = delayMs >= 1000 ? `${(delayMs / 1000).toFixed(1)}s` : `${delayMs}ms`;
    const compactReason = reason.replace(/\s+/g, " ").trim();
    const shortReason = compactReason.length > 120 ? `${compactReason.slice(0, 117)}...` : compactReason;
    this.stdout.write(
      `${this.color(SGR_YELLOW, `\n⏳ [retry ${attempt}/${maxAttempts}]`)} ${this.color(SGR_DIM, `retrying in ${waitLabel} (${shortReason})`)}\n`,
    );
    this.startTransient(`Retrying in ${waitLabel} (attempt ${attempt + 1}/${maxAttempts})...`);
  }

  onThoughtDelta(text: string): void {
    this.clearTransient();
    if (!this.wroteThoughtHeader) {
      this.stdout.write(this.color(SGR_DIM, "\n[thought] "));
      this.wroteThoughtHeader = true;
    }
    this.stdout.write(this.color(SGR_DIM, text));
  }

  private textBuffer = "";
  private inCodeBlock = false;
  private codeBlockLang = "";
  private codeBlockBuffer = "";

  onTextDelta(text: string): void {
    this.clearTransient();
    if (!this.wroteTextInTurn) {
      this.stdout.write(this.wroteThoughtHeader ? "\n\n" : "\n");
      if (this.isTTY) {
        this.stdout.write(this.color(SGR_BOLD_GREEN, "◆ "));
      }
    }
    this.wroteTextInTurn = true;

    this.textBuffer += text;
    const lines = this.textBuffer.split("\n");
    // Keep last partial line in buffer
    this.textBuffer = lines.pop() ?? "";

    for (const line of lines) {
      if (line.trim().startsWith("```")) {
        if (!this.inCodeBlock) {
          this.inCodeBlock = true;
          this.codeBlockLang = line.trim().slice(3).trim();
          this.codeBlockBuffer = "";
        } else {
          this.inCodeBlock = false;
          const highlighted = highlightCodeBlock(this.codeBlockBuffer, this.codeBlockLang, this.useColor);
          this.stdout.write(`${highlighted}\n`);
          this.codeBlockLang = "";
          this.codeBlockBuffer = "";
        }
      } else if (this.inCodeBlock) {
        this.codeBlockBuffer += (this.codeBlockBuffer ? "\n" : "") + line;
      } else {
        this.stdout.write(`${line}\n`);
      }
    }

    if (this.textBuffer && !this.inCodeBlock) {
      this.stdout.write(this.textBuffer);
      this.textBuffer = "";
    }
  }

  onToolStart(toolName: string, args: Record<string, unknown>): void {
    this.clearTransient();
    this.wroteTextInTurn = false;
    const preview = this.formatArgsPreview(args);
    const badge = this.color(SGR_BOLD_MAGENTA, "⚙️  TOOL");
    this.stdout.write(`\n${badge} ${this.color(SGR_BOLD_CYAN, toolName)}${preview ? this.color(SGR_DIM, ` (${preview})`) : ""}\n`);
    this.startTransient(`Running ${toolName}...`);
  }

  onToolResult(result: ToolResult): void {
    this.clearTransient();
    const badge = result.ok ? this.color(SGR_GREEN, "✔ SUCCESS") : this.color(SGR_RED, "✘ FAILED");
    this.stdout.write(`  └─ ${badge} ${this.color(SGR_DIM, result.toolName)}\n`);
    if (result.diff) {
      this.renderDiff(result.diff);
    }
  }

  onPlanUpdated(plan: TaskPlan): void {
    this.clearTransient();
    this.stdout.write(this.color(SGR_BOLD_MAGENTA, "\n📋 Agent Plan:\n"));
    for (const item of plan.items) {
      const icon =
        item.status === "completed"
          ? this.color(SGR_GREEN, "✔")
          : item.status === "in_progress"
            ? this.color(SGR_YELLOW, "▶")
            : item.status === "failed"
              ? this.color(SGR_RED, "✘")
              : this.color(SGR_DIM, "•");
      const titleColor = item.status === "completed" ? SGR_DIM : item.status === "in_progress" ? SGR_BOLD_WHITE : SGR_DIM;
      this.stdout.write(`  ${icon} ${this.color(SGR_CYAN, item.id)}. ${this.color(titleColor, item.title)}\n`);
    }
  }

  onWarning(message: string): void {
    this.clearTransient();
    this.stderr.write(this.color(SGR_YELLOW, `\n⚠️  [warning] ${message}\n`));
  }

  onSubagentStart(started: SubagentStarted): void {
    const { subagentId, agentName, role } = started;
    this.clearTransient();
    this.stdout.write(
      this.color(SGR_CYAN, `\n[agent:${agentName} (${subagentId})] `) + this.color(SGR_DIM, `started: ${role}\n`),
    );
  }

  onSubagentProgress(progress: SubagentProgress): void {
    const { subagentId, agentName, message } = progress;
    this.clearTransient();
    this.stdout.write(this.color(SGR_DIM, `  [agent:${agentName} (${subagentId})] ${message}\n`));
  }

  onSubagentEnd(ended: SubagentEnded): void {
    const { subagentId, agentName, status, durationMs } = ended;
    this.clearTransient();
    const icon = status === "completed" ? this.color(SGR_GREEN, "✔") : this.color(SGR_RED, "✘");
    const secs = (durationMs / 1000).toFixed(1);
    this.stdout.write(
      `${icon} ${this.color(SGR_CYAN, `[agent:${agentName} (${subagentId})]`)} ${status} (${secs}s)\n`,
    );
  }

  finishTurn(): void {
    this.clearTransient();
    if (this.wroteTextInTurn || this.wroteThoughtHeader) {
      this.stdout.write("\n");
    }
  }

  renderStatusBar(status: StatusState): void {
    if (!this.isTTY) return;
    const promptTokens = status.lastPromptTokens > 0 ? status.lastPromptTokens : 0;
    const pct = status.contextWindowTokens > 0
      ? Math.min(100, (promptTokens / status.contextWindowTokens) * 100).toFixed(1)
      : "0.0";
    const barWidth = 10;
    const filled = Math.round(
      (Math.min(promptTokens, status.contextWindowTokens) / (status.contextWindowTokens || 1)) * barWidth,
    );
    const progressBlock = "█".repeat(Math.max(0, filled)) + "░".repeat(Math.max(0, barWidth - filled));

    const statusLine = this.color(SGR_DIM, "┌─ ") +
      this.color(SGR_BOLD_CYAN, status.model) +
      this.color(SGR_DIM, ` │ 🧠 ${status.reasoning} │ 🛡️ ${status.permissionMode} │ 📊 [${progressBlock}] ${pct}% (${promptTokens}/${status.contextWindowTokens})`);

    this.stdout.write(`${statusLine}\n`);
  }

  private colorDiffLine(line: string): string {
    if (line.startsWith("+") && !line.startsWith("+++")) return this.color(SGR_GREEN, line);
    if (line.startsWith("-") && !line.startsWith("---")) return this.color(SGR_RED, line);
    if (line.startsWith("@@")) return this.color(SGR_CYAN, line);
    return this.color(SGR_DIM, line);
  }

  private renderDiff(diff: string): void {
    for (const line of diff.split("\n")) {
      this.stdout.write(`    ${this.colorDiffLine(line)}\n`);
    }
  }

  private formatArgsPreview(args: Record<string, unknown>): string {
    const first = Object.entries(args)[0];
    if (!first) return "";
    const val = typeof first[1] === "string" ? first[1] : JSON.stringify(first[1]);
    const trimmed = val.length > 60 ? `${val.slice(0, 57)}...` : val;
    return `${first[0]}=${trimmed}`;
  }
}
