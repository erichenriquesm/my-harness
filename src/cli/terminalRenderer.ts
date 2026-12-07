import type { TaskPlan, ToolResult } from "../core/types.ts";
import type { UiRenderer } from "../runtime/contracts.ts";
import { highlightCodeBlock } from "./syntaxHighlighter.ts";

export interface TerminalRendererOptions {
  readonly stdout?: NodeJS.WriteStream;
  readonly stderr?: NodeJS.WriteStream;
  readonly noColor?: boolean;
  readonly isTTY?: boolean;
}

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
    return this.useColor ? `\x1b[${code}m${text}\x1b[0m` : text;
  }

  private startTransient(label: string): void {
    this.clearTransient();
    if (!this.isTTY) return;

    this.hasTransientLine = true;
    this.spinnerIndex = 0;

    const renderFrame = () => {
      const frame = SPINNER_FRAMES[this.spinnerIndex % SPINNER_FRAMES.length] ?? "⠋";
      this.spinnerIndex += 1;
      this.stdout.write(`\r\x1b[2K${this.color("90", `${frame} ${label}`)}`);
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
      this.stdout.write("\r\x1b[2K");
      this.hasTransientLine = false;
    }
  }

  onThinkingStart(): void {
    this.wroteThoughtHeader = false;
    this.wroteTextInTurn = false;
    this.startTransient("Thinking...");
  }

  onRetry(attempt: number, maxAttempts: number, delayMs: number, reason: string): void {
    this.clearTransient();
    const waitLabel = delayMs >= 1000 ? `${(delayMs / 1000).toFixed(1)}s` : `${delayMs}ms`;
    const compactReason = reason.replace(/\s+/g, " ").trim();
    const shortReason = compactReason.length > 120 ? `${compactReason.slice(0, 117)}...` : compactReason;
    this.stdout.write(
      `${this.color("33", `\n⏳ [retry ${attempt}/${maxAttempts}]`)} ${this.color("90", `retrying in ${waitLabel} (${shortReason})`)}\n`,
    );
    this.startTransient(`Retrying in ${waitLabel} (attempt ${attempt + 1}/${maxAttempts})...`);
  }

  onThoughtDelta(text: string): void {
    this.clearTransient();
    if (!this.wroteThoughtHeader) {
      this.stdout.write(this.color("90", "\n[thought] "));
      this.wroteThoughtHeader = true;
    }
    this.stdout.write(this.color("90", text));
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
        this.stdout.write(this.color("1;32", "◆ "));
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
    const badge = this.color("1;35", "⚙️  TOOL");
    this.stdout.write(`\n${badge} ${this.color("1;36", toolName)}${preview ? this.color("90", ` (${preview})`) : ""}\n`);
    this.startTransient(`Running ${toolName}...`);
  }

  onToolResult(result: ToolResult): void {
    this.clearTransient();
    const badge = result.ok ? this.color("32", "✔ SUCCESS") : this.color("31", "✘ FAILED");
    this.stdout.write(`  └─ ${badge} ${this.color("90", result.toolName)}\n`);
    if (result.diff) {
      this.renderDiff(result.diff);
    }
  }

  onPlanUpdated(plan: TaskPlan): void {
    this.clearTransient();
    this.stdout.write(this.color("1;35", "\n📋 Agent Plan:\n"));
    for (const item of plan.items) {
      const icon =
        item.status === "completed"
          ? this.color("32", "✔")
          : item.status === "in_progress"
            ? this.color("33", "▶")
            : item.status === "failed"
              ? this.color("31", "✘")
              : this.color("90", "•");
      const titleColor = item.status === "completed" ? "90" : item.status === "in_progress" ? "1;37" : "90";
      this.stdout.write(`  ${icon} ${this.color("36", item.id)}. ${this.color(titleColor, item.title)}\n`);
    }
  }

  onWarning(message: string): void {
    this.clearTransient();
    this.stderr.write(this.color("33", `\n⚠️  [warning] ${message}\n`));
  }

  onSubagentStart(subagentId: string, agentName: string, role: string): void {
    this.clearTransient();
    this.stdout.write(
      this.color("36", `\n[agent:${agentName} (${subagentId})] `) + this.color("90", `started: ${role}\n`),
    );
  }

  onSubagentProgress(subagentId: string, agentName: string, message: string): void {
    this.clearTransient();
    this.stdout.write(this.color("90", `  [agent:${agentName} (${subagentId})] ${message}\n`));
  }

  onSubagentEnd(subagentId: string, agentName: string, status: string, durationMs: number): void {
    this.clearTransient();
    const icon = status === "completed" ? this.color("32", "✔") : this.color("31", "✘");
    const secs = (durationMs / 1000).toFixed(1);
    this.stdout.write(
      `${icon} ${this.color("36", `[agent:${agentName} (${subagentId})]`)} ${status} (${secs}s)\n`,
    );
  }

  finishTurn(): void {
    this.clearTransient();
    if (this.wroteTextInTurn || this.wroteThoughtHeader) {
      this.stdout.write("\n");
    }
  }

  renderStatusBar(model: string, reasoning: string, permissionMode: string, tokenUsage: { lastPromptTokens: number; totalTokens: number }, contextWindowTokens: number): void {
    if (!this.isTTY) return;
    const promptTokens = tokenUsage.lastPromptTokens > 0 ? tokenUsage.lastPromptTokens : 0;
    const pct = contextWindowTokens > 0 ? Math.min(100, (promptTokens / contextWindowTokens) * 100).toFixed(1) : "0.0";
    const barWidth = 10;
    const filled = Math.round((Math.min(promptTokens, contextWindowTokens) / (contextWindowTokens || 1)) * barWidth);
    const progressBlock = "█".repeat(Math.max(0, filled)) + "░".repeat(Math.max(0, barWidth - filled));

    const statusLine = this.color("90", "┌─ ") +
      this.color("1;36", model) +
      this.color("90", ` │ 🧠 ${reasoning} │ 🛡️ ${permissionMode} │ 📊 [${progressBlock}] ${pct}% (${promptTokens}/${contextWindowTokens})`);

    this.stdout.write(`${statusLine}\n`);
  }

  private colorDiffLine(line: string): string {
    if (line.startsWith("+") && !line.startsWith("+++")) return this.color("32", line);
    if (line.startsWith("-") && !line.startsWith("---")) return this.color("31", line);
    if (line.startsWith("@@")) return this.color("36", line);
    return this.color("90", line);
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
