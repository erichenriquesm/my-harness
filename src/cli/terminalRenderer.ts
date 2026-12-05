import type { TaskPlan, ToolResult } from "../core/types.ts";
import type { UiRenderer } from "../runtime/contracts.ts";

export interface TerminalRendererOptions {
  readonly stdout?: NodeJS.WriteStream;
  readonly stderr?: NodeJS.WriteStream;
  readonly noColor?: boolean;
}

export class TerminalRenderer implements UiRenderer {
  private readonly stdout: NodeJS.WriteStream;
  private readonly stderr: NodeJS.WriteStream;
  private readonly useColor: boolean;
  private wroteThoughtHeader = false;
  private wroteTextInTurn = false;

  constructor(options: TerminalRendererOptions = {}) {
    this.stdout = options.stdout ?? process.stdout;
    this.stderr = options.stderr ?? process.stderr;
    this.useColor = !(options.noColor ?? Boolean(process.env.NO_COLOR));
  }

  private color(code: string, text: string): string {
    return this.useColor ? `\x1b[${code}m${text}\x1b[0m` : text;
  }

  onThinkingStart(): void {
    this.wroteThoughtHeader = false;
    this.wroteTextInTurn = false;
  }

  onThoughtDelta(text: string): void {
    if (!this.wroteThoughtHeader) {
      this.stdout.write(this.color("90", "\n[thinking] "));
      this.wroteThoughtHeader = true;
    }
    this.stdout.write(this.color("90", text));
  }

  onTextDelta(text: string): void {
    if (this.wroteThoughtHeader && !this.wroteTextInTurn) {
      this.stdout.write("\n\n");
    }
    this.wroteTextInTurn = true;
    this.stdout.write(text);
  }

  onToolStart(toolName: string, args: Record<string, unknown>): void {
    const preview = this.formatArgsPreview(args);
    this.stdout.write(this.color("36", `\n> ${toolName}${preview ? ` (${preview})` : ""}\n`));
  }

  onToolResult(result: ToolResult): void {
    const badge = result.ok ? this.color("32", "✓") : this.color("31", "✗");
    this.stdout.write(`  ${badge} ${result.toolName}\n`);
    if (result.diff) {
      this.renderDiff(result.diff);
    }
  }

  onPlanUpdated(plan: TaskPlan): void {
    this.stdout.write(this.color("35", "\n[plan]\n"));
    for (const item of plan.items) {
      const icon =
        item.status === "completed"
          ? this.color("32", "✓")
          : item.status === "in_progress"
            ? this.color("33", "▸")
            : item.status === "failed"
              ? this.color("31", "✗")
              : "○";
      this.stdout.write(`  ${icon} ${item.id}. ${item.title}\n`);
    }
  }

  onWarning(message: string): void {
    this.stderr.write(this.color("33", `\n[warning] ${message}\n`));
  }

  finishTurn(): void {
    if (this.wroteTextInTurn || this.wroteThoughtHeader) {
      this.stdout.write("\n");
    }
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
