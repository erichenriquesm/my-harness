import type { TaskPlan, ToolResult } from "../../../core/types.ts";
import type { SubagentEnded, SubagentProgress, SubagentStarted } from "../../../runtime/contracts.ts";
import { stripAnsi } from "../../replInput.ts";
import { sanitizeText } from "./textLayout.ts";
import { STYLE } from "./styles.ts";
import type { StyledLine } from "./types/index.ts";

function diffStyle(line: string): string {
  if (line.startsWith("+") && !line.startsWith("+++")) return STYLE.add;
  if (line.startsWith("-") && !line.startsWith("---")) return STYLE.del;
  if (line.startsWith("@@")) return STYLE.hunk;
  return STYLE.dim;
}

function planIcon(status: string): { icon: string; style: string } {
  switch (status) {
    case "completed":
      return { icon: "✔", style: STYLE.ok };
    case "in_progress":
      return { icon: "▶", style: STYLE.warn };
    case "failed":
      return { icon: "✘", style: STYLE.fail };
    default:
      return { icon: "•", style: STYLE.dim };
  }
}

function formatPreview(args: Record<string, unknown>): string {
  const first = Object.entries(args)[0];
  if (!first) return "";
  const value = typeof first[1] === "string" ? first[1] : JSON.stringify(first[1]);
  const compact = value.replace(/\s+/g, " ").trim();
  return compact.length > 70 ? `${compact.slice(0, 67)}...` : compact;
}

/**
 * In-memory conversation transcript for the TUI. Streaming text/thought deltas
 * are buffered into complete lines so the renderer can wrap them reliably.
 */
export class Transcript {
  private readonly entries: StyledLine[] = [];
  private stream = "";
  private streamStyle = "";
  private streamPrefix = "";
  private prefixPending = false;
  private inCode = false;
  private sinkBuffer = "";

  get lines(): readonly StyledLine[] {
    return this.entries;
  }

  getPartial(): StyledLine | null {
    if (this.stream.length === 0) return null;
    const style = this.streamStyle === STYLE.assistant && this.inCode ? STYLE.code : this.streamStyle;
    const text = this.prefixPending ? `${this.streamPrefix}${this.stream}` : this.stream;
    return { text: sanitizeText(text), style };
  }

  private push(text: string, style?: string): void {
    this.entries.push({ text: sanitizeText(text), style });
  }

  addLine(text: string, style?: string): void {
    for (const line of text.split("\n")) this.push(line, style);
  }

  addBlank(): void {
    const last = this.entries[this.entries.length - 1];
    if (this.entries.length === 0 || (last && last.text !== "")) this.push("");
  }

  clear(): void {
    this.entries.length = 0;
    this.stream = "";
    this.prefixPending = false;
    this.inCode = false;
    this.sinkBuffer = "";
  }

  addUser(text: string): void {
    this.flushStream();
    this.addBlank();
    text.split("\n").forEach((line, index) => {
      this.push(`${index === 0 ? "❯ " : "  "}${line}`, STYLE.user);
    });
    this.addBlank();
  }

  addSystem(text: string, style: string = STYLE.system): void {
    this.flushStream();
    this.addLine(text, style);
  }

  addWarning(message: string): void {
    this.flushStream();
    this.push(`⚠ ${message}`, STYLE.warn);
  }

  addError(message: string): void {
    this.flushStream();
    this.push(`✘ ${message}`, STYLE.error);
  }

  addToolStart(toolName: string, args: Record<string, unknown>): void {
    this.flushStream();
    const preview = formatPreview(args);
    this.push(`⚙ ${toolName}${preview ? ` · ${preview}` : ""}`, STYLE.tool);
  }

  addToolResult(result: ToolResult): void {
    this.flushStream();
    const badge = result.ok ? "✔" : "✘";
    this.push(`  ${badge} ${result.toolName}`, result.ok ? STYLE.ok : STYLE.fail);
    if (result.diff) {
      for (const line of result.diff.split("\n")) {
        this.push(`    ${line}`, diffStyle(line));
      }
    }
  }

  addPlan(plan: TaskPlan): void {
    this.flushStream();
    this.addBlank();
    this.push("📋 Agent plan", STYLE.plan);
    for (const item of plan.items) {
      const { icon, style } = planIcon(item.status);
      this.push(`  ${icon} ${item.id}. ${item.title}`, style);
    }
  }

  addSubagentStart(started: SubagentStarted): void {
    const { subagentId, agentName, role } = started;
    this.flushStream();
    this.push(`◐ agent:${agentName} (${subagentId}) started · ${role}`, STYLE.accent);
  }

  addSubagentProgress(progress: SubagentProgress): void {
    const { subagentId, agentName, message } = progress;
    this.push(`  agent:${agentName} (${subagentId}) ${message}`, STYLE.dim);
  }

  addSubagentEnd(ended: SubagentEnded): void {
    const { subagentId, agentName, status, durationMs } = ended;
    const seconds = (durationMs / 1000).toFixed(1);
    this.push(
      `${status === "completed" ? "✔" : "✘"} agent:${agentName} (${subagentId}) ${status} (${seconds}s)`,
      status === "completed" ? STYLE.ok : STYLE.fail,
    );
  }

  appendThought(text: string): void {
    this.appendStream(text, STYLE.thought, "… ");
  }

  appendAssistant(text: string): void {
    this.appendStream(text, STYLE.assistant, "◆ ");
  }

  /** Feed output written by slash commands, stripping ANSI and buffering lines. */
  addSinkChunk(chunk: string): void {
    this.sinkBuffer += stripAnsi(chunk);
    let newline = this.sinkBuffer.indexOf("\n");
    while (newline >= 0) {
      this.push(this.sinkBuffer.slice(0, newline), STYLE.system);
      this.sinkBuffer = this.sinkBuffer.slice(newline + 1);
      newline = this.sinkBuffer.indexOf("\n");
    }
  }

  flushSink(): void {
    if (this.sinkBuffer.length > 0) {
      this.push(this.sinkBuffer, STYLE.system);
      this.sinkBuffer = "";
    }
  }

  flushStream(): void {
    if (this.stream.length > 0) {
      this.pushStreamLine(this.stream);
      this.stream = "";
    }
    this.streamStyle = "";
    this.prefixPending = false;
    this.inCode = false;
  }

  private appendStream(text: string, style: string, prefix: string): void {
    if (this.streamStyle !== style) {
      this.flushStream();
      this.streamStyle = style;
      this.streamPrefix = prefix;
      this.prefixPending = true;
    }
    this.stream += text;
    let newline = this.stream.indexOf("\n");
    while (newline >= 0) {
      this.pushStreamLine(this.stream.slice(0, newline));
      this.stream = this.stream.slice(newline + 1);
      newline = this.stream.indexOf("\n");
    }
  }

  private pushStreamLine(raw: string): void {
    if (this.streamStyle === STYLE.assistant) {
      const trimmed = raw.trimStart();
      if (trimmed.startsWith("```")) {
        let line = raw;
        if (this.prefixPending) {
          line = `${this.streamPrefix}${line}`;
          this.prefixPending = false;
        }
        this.inCode = !this.inCode;
        this.push(line, STYLE.dim);
        return;
      }
      if (this.inCode) {
        let line = raw;
        if (this.prefixPending) {
          line = `${this.streamPrefix}${line}`;
          this.prefixPending = false;
        }
        this.push(line, STYLE.code);
        return;
      }
    }

    let line = raw;
    if (this.prefixPending) {
      line = `${this.streamPrefix}${line}`;
      this.prefixPending = false;
    }
    this.push(line, this.streamStyle);
  }
}
