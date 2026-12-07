import type { TaskPlan, ToolResult } from "../../core/types.ts";
import { stripAnsi } from "../replInput.ts";

/**
 * Semantic style codes (SGR parameters). Kept as plain strings so the pure
 * layout layer does not depend on a color library.
 */
export const STYLE = {
  title: "1;36",
  accent: "1;36",
  dim: "90",
  text: "37",
  user: "1;37",
  assistant: "37",
  thought: "3;90",
  tool: "1;35",
  ok: "32",
  fail: "31",
  warn: "33",
  error: "1;31",
  code: "36",
  plan: "1;35",
  add: "32",
  del: "31",
  hunk: "36",
  system: "90",
  spinner: "1;33",
} as const;

export interface StyledLine {
  readonly text: string;
  readonly style?: string;
}

export interface Suggestion {
  readonly usage: string;
  readonly description: string;
}

export interface StatusState {
  readonly model: string;
  readonly reasoning: string;
  readonly permissionMode: string;
  readonly lastPromptTokens: number;
  readonly totalTokens: number;
  readonly contextWindowTokens: number;
  readonly sessionId?: string;
  readonly gitBranch?: string;
  readonly busy?: string;
  readonly spinner?: string;
}

export interface ApprovalModal {
  readonly title: string;
  readonly lines: readonly string[];
  readonly hint: string;
}

export interface FrameInput {
  readonly rows: number;
  readonly cols: number;
  readonly useColor: boolean;
  readonly transcript: readonly StyledLine[];
  readonly partial?: StyledLine;
  readonly status: StatusState;
  readonly inputBuffer: string;
  readonly inputCursor: number;
  readonly inputPrompt: string;
  readonly inputActive: boolean;
  readonly scrollOffset: number;
  /** Rows the input window is panned up from its auto-follow position. */
  readonly inputScroll?: number;
  readonly suggestions?: readonly Suggestion[];
  readonly modal?: ApprovalModal;
}

export interface Frame {
  readonly lines: readonly string[];
  readonly cursorRow: number;
  readonly cursorCol: number;
  readonly hideCursor: boolean;
  /** Scroll offset actually used after clamping to the visible content. */
  readonly scrollOffset: number;
  /** Rows the input window is actually panned up (after clamping). */
  readonly inputScroll: number;
  /** Maximum pan the input window can apply for the current cursor position. */
  readonly inputMaxScroll: number;
  /** Total visual rows the input buffer currently needs. */
  readonly inputRows: number;
  /** Visual rows available for the input block. */
  readonly inputHeight: number;
}

const ANSI_GLOBAL = /\x1b\[[0-9;]*m/g;
const ESCAPE_SEQUENCES = /\x1b\[[0-9;?]*[a-zA-Z]/g;
const CONTROL_CHARS = /[\x00-\x08\x0b-\x1f\x7f]/g;

function displayChars(text: string): string[] {
  return Array.from(text);
}

/**
 * Remove terminal escape sequences and control characters from untrusted text
 * (model output, tool diffs, pasted input) before it reaches the screen.
 */
export function sanitizeText(text: string): string {
  return text.replace(ESCAPE_SEQUENCES, "").replace(CONTROL_CHARS, "");
}

/** Visible width of a string, ignoring SGR sequences. */
export function visibleWidth(text: string): number {
  return displayChars(text.replace(ANSI_GLOBAL, "")).length;
}

/** Paint a line with an SGR code when color is enabled. */
export function paint(style: string | undefined, text: string, useColor: boolean): string {
  if (!useColor || !style || text.length === 0) return text;
  return `\x1b[${style}m${text}\x1b[0m`;
}

/** Truncate an ANSI-colored string to a visible width, appending an ellipsis. */
export function truncateAnsi(text: string, width: number): string {
  const max = Math.max(0, width);
  if (visibleWidth(text) <= max) return text;
  if (max === 0) return "";

  let out = "";
  let visible = 0;
  let i = 0;
  while (i < text.length && visible < max - 1) {
    if (text[i] === "\x1b") {
      const match = /^\x1b\[[0-9;]*m/.exec(text.slice(i));
      if (match) {
        out += match[0];
        i += match[0].length;
        continue;
      }
    }
    const cp = text.codePointAt(i);
    if (cp === undefined) break;
    const ch = String.fromCodePoint(cp);
    out += ch;
    i += ch.length;
    visible += 1;
  }
  return `${out}…\x1b[0m`;
}

/** Clip plain (non-ANSI) text to a width, appending an ellipsis. */
export function clipPlain(text: string, width: number): string {
  const chars = displayChars(text);
  const max = Math.max(0, width);
  if (chars.length <= max) return text;
  if (max === 0) return "";
  return `${chars.slice(0, max - 1).join("")}…`;
}

/** Left/right pads an ANSI-aware line so it spans exactly `width` columns. */
export function padBetween(left: string, right: string, width: number): string {
  const max = Math.max(1, width);
  const leftWidth = visibleWidth(left);
  const rightWidth = visibleWidth(right);
  if (leftWidth + rightWidth + 1 <= max) {
    return `${left}${" ".repeat(max - leftWidth - rightWidth)}${right}`;
  }

  const rightHalf = Math.floor(max / 2);
  const rightText = rightWidth > rightHalf ? truncateAnsi(right, rightHalf) : right;
  const leftMax = Math.max(0, max - visibleWidth(rightText) - 1);
  const leftText = leftWidth > leftMax ? truncateAnsi(left, leftMax) : left;
  const gap = Math.max(0, max - visibleWidth(leftText) - visibleWidth(rightText));
  return `${leftText}${" ".repeat(gap)}${rightText}`;
}

/** Hard-wrap plain text at a fixed width. */
export function wrapPlain(text: string, width: number): string[] {
  const w = Math.max(1, Math.floor(width));
  const chars = displayChars(text);
  if (chars.length === 0) return [""];
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += w) {
    out.push(chars.slice(i, i + w).join(""));
  }
  return out;
}

export interface InputLayout {
  readonly rows: readonly string[];
  readonly cursorRow: number;
  readonly cursorCol: number;
}

/**
 * Lay out the multi-line input block and the cursor in one pass, so the drawn
 * rows and the reported cursor position can never disagree. Wrapping mirrors
 * terminal behavior: the prompt only prefixes the first visual row, while
 * continuation logical lines are indented to keep text aligned.
 */
export function layoutInput(buffer: string, cursor: number, prompt: string, cols: number): InputLayout {
  const width = Math.max(10, Math.floor(cols));
  const promptWidth = displayChars(prompt).length;
  const lines = buffer.split("\n");
  const rows: string[] = [];
  const safeCursor = Math.max(0, Math.min(cursor, buffer.length));
  let offset = 0;
  let cursorRow = 0;
  let cursorCol = promptWidth;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const chars = displayChars(line);
    const prefix = index === 0 ? prompt : " ".repeat(promptWidth);
    const localCursor = safeCursor >= offset && safeCursor <= offset + line.length
      ? safeCursor - offset
      : -1;

    let rowText = prefix;
    let col = displayChars(prefix).length;
    let rowIndex = rows.length;
    let placed = false;

    const place = (targetRow: number, targetCol: number): void => {
      if (placed) return;
      cursorRow = targetRow;
      cursorCol = targetCol;
      placed = true;
    };

    if (localCursor === 0) place(rowIndex, col);

    for (let i = 0; i < chars.length; i++) {
      if (localCursor === i) place(rowIndex, col);
      if (col >= width) {
        rows.push(rowText);
        rowIndex = rows.length;
        rowText = "";
        col = 0;
        if (localCursor === i) place(rowIndex, col);
      }
      rowText += chars[i];
      col += 1;
    }

    if (localCursor === chars.length) {
      // Keep the cursor on the drawn row when the line fills the width exactly.
      place(rowIndex, col >= width ? width - 1 : col);
    }

    rows.push(rowText);
    offset += line.length + 1;
  }

  return { rows, cursorRow, cursorCol };
}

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

  addSubagentStart(subagentId: string, agentName: string, role: string): void {
    this.flushStream();
    this.push(`◐ agent:${agentName} (${subagentId}) started · ${role}`, STYLE.accent);
  }

  addSubagentProgress(subagentId: string, agentName: string, message: string): void {
    this.push(`  agent:${agentName} (${subagentId}) ${message}`, STYLE.dim);
  }

  addSubagentEnd(subagentId: string, agentName: string, status: string, durationMs: number): void {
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

function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

function shortId(sessionId: string | undefined): string {
  if (!sessionId) return "";
  const compact = sessionId.replace(/-/g, "");
  return compact.length > 8 ? compact.slice(0, 8) : compact;
}

function buildHeader(status: StatusState, cols: number, useColor: boolean): string[] {
  const sessionTag = status.sessionId ? ` · ${shortId(status.sessionId)}` : "";
  const branch = status.gitBranch ? ` · ${status.gitBranch}` : "";
  const left = `${paint(STYLE.title, " my-harness", useColor)}${paint(STYLE.dim, sessionTag, useColor)}`;
  const right = paint(
    STYLE.dim,
    `${status.model} · ${status.reasoning} · ${status.permissionMode}${branch}`,
    useColor,
  );
  return [padBetween(left, right, cols), paint(STYLE.dim, "─".repeat(cols), useColor)];
}

function buildFooter(status: StatusState, scrollOffset: number, cols: number, useColor: boolean): string {
  const pct = status.contextWindowTokens > 0
    ? ((status.lastPromptTokens / status.contextWindowTokens) * 100).toFixed(0)
    : "0";
  const scroll = scrollOffset > 0 ? `↑${scrollOffset} ` : "";
  const right = `${scroll}ctx ${pct}% · ${formatTokens(status.lastPromptTokens)}/${formatTokens(status.contextWindowTokens)}`;

  const leftPlain = "Enter send · Shift/Alt+Enter newline · /help · PgUp/PgDn · Ctrl+C";
  const left = status.busy
    ? paint(STYLE.spinner, `${status.spinner ?? "⠋"} ${status.busy}`, useColor)
    : paint(STYLE.dim, leftPlain, useColor);

  return padBetween(left, paint(STYLE.dim, right, useColor), cols);
}

function renderInputLine(raw: string, prompt: string, cols: number, useColor: boolean): string {
  if (raw.startsWith(prompt) && prompt.length > 0) {
    const rest = raw.slice(prompt.length);
    const rendered = `${paint(STYLE.accent, prompt, useColor)}${paint(STYLE.user, rest, useColor)}`;
    return truncateAnsi(rendered, cols);
  }
  return truncateAnsi(paint(STYLE.user, raw, useColor), cols);
}

function renderSuggestion(item: Suggestion, cols: number, useColor: boolean): string {
  const usage = clipPlain(item.usage, 24).padEnd(24);
  const line = `${paint(STYLE.accent, usage, useColor)} ${paint(STYLE.dim, item.description, useColor)}`;
  return truncateAnsi(`  ${line}`, cols);
}

/**
 * Compose the full-screen frame. Pure: no terminal access, so it is easy to
 * test at different terminal sizes and states.
 */
export function buildFrame(input: FrameInput): Frame {
  const cols = Math.max(20, input.cols);
  const rows = Math.max(8, input.rows);
  const useColor = input.useColor;

  const header = buildHeader(input.status, cols, useColor);

  // Input block (or approval modal).
  const modal = input.modal;
  let inputVisual: string[] = [];
  let cursorRowInBlock = 0;
  let cursorColInBlock = 0;

  if (!modal) {
    const layout = layoutInput(input.inputBuffer, input.inputCursor, input.inputPrompt, cols);
    inputVisual = [...layout.rows];
    cursorRowInBlock = layout.cursorRow;
    cursorColInBlock = layout.cursorCol;
    if (inputVisual.length === 0) inputVisual = [input.inputPrompt];
  }

  const suggestions = modal ? [] : (input.suggestions ?? []);
  const maxSuggestionRows = Math.max(0, Math.min(6, rows - 10));
  const suggestionRows = Math.min(suggestions.length, maxSuggestionRows);

  const maxInputRows = Math.max(1, Math.min(8, rows - 8 - suggestionRows));
  const modalRows = modal ? Math.min(modal.lines.length + 2, Math.max(1, rows - 8)) : 0;
  const inputHeight = modal ? modalRows : Math.min(maxInputRows, Math.max(1, inputVisual.length));
  let inputWindowStart = 0;
  let inputMaxScroll = 0;
  let inputScrollApplied = 0;
  if (!modal && inputVisual.length > inputHeight) {
    const cursor = Math.min(cursorRowInBlock, inputVisual.length - 1);
    const autoStart = Math.min(
      Math.max(0, cursor - inputHeight + 1),
      inputVisual.length - inputHeight,
    );
    // Panning up from the auto-follow position lets a large paste be reviewed
    // without moving the cursor. The cursor is hidden when it leaves the window.
    const requested = Math.max(0, Math.floor(input.inputScroll ?? 0));
    inputMaxScroll = autoStart;
    inputWindowStart = Math.max(0, autoStart - requested);
    inputScrollApplied = autoStart - inputWindowStart;
  }

  const viewport = Math.max(1, rows - 5 - inputHeight - suggestionRows);

  // Wrap the transcript to the terminal width.
  const visual: StyledLine[] = [];
  for (const line of input.transcript) {
    for (const chunk of wrapPlain(line.text, cols)) {
      visual.push({ text: chunk, style: line.style });
    }
  }
  if (input.partial) {
    for (const chunk of wrapPlain(input.partial.text, cols)) {
      visual.push({ text: chunk, style: input.partial.style });
    }
  }

  const totalVisual = visual.length;
  // Clamp to the point where the oldest line sits at the top of the viewport,
  // so scrolling never reveals empty space above the transcript.
  const offset = Math.max(0, Math.min(input.scrollOffset, Math.max(0, totalVisual - viewport)));
  const end = Math.max(0, totalVisual - offset);
  const start = Math.max(0, end - viewport);
  const windowLines = visual.slice(start, end);
  const padTop = Math.max(0, viewport - windowLines.length);

  const lines: string[] = [...header];

  for (let i = 0; i < viewport; i++) {
    const line = windowLines[i - padTop];
    lines.push(line ? paint(line.style, line.text, useColor) : "");
  }

  lines.push(paint(STYLE.dim, "─".repeat(cols), useColor));

  if (suggestionRows > 0) {
    const hidden = suggestions.length - suggestionRows;
    for (let i = 0; i < suggestionRows; i++) {
      if (hidden > 0 && i === suggestionRows - 1) {
        lines.push(truncateAnsi(paint(STYLE.dim, `  … +${hidden} more`, useColor), cols));
      } else {
        lines.push(renderSuggestion(suggestions[i]!, cols, useColor));
      }
    }
  }

  if (modal) {
    lines.push(padBetween(paint(STYLE.warn, `⚠ ${modal.title}`, useColor), paint(STYLE.dim, "approval", useColor), cols));
    for (let i = 0; i < inputHeight - 2; i++) {
      const text = modal.lines[i];
      lines.push(text ? paint(STYLE.text, clipPlain(text, cols), useColor) : "");
    }
    lines.push(paint(STYLE.warn, clipPlain(modal.hint, cols), useColor));
  } else {
    for (let i = 0; i < inputHeight; i++) {
      const raw = inputVisual[inputWindowStart + i];
      lines.push(raw ? renderInputLine(raw, input.inputPrompt, cols, useColor) : "");
    }
  }

  lines.push(paint(STYLE.dim, "─".repeat(cols), useColor));
  lines.push(buildFooter(input.status, offset, cols, useColor));

  const inputTop = header.length + viewport + 1 + suggestionRows;
  const cursorVisible = !modal
    && cursorRowInBlock >= inputWindowStart
    && cursorRowInBlock < inputWindowStart + inputHeight;
  const cursorRow = inputTop + Math.max(0, cursorRowInBlock - inputWindowStart);
  const cursorCol = Math.min(Math.max(0, cursorColInBlock), cols - 1);
  const hideCursor = Boolean(modal) || !input.inputActive || !cursorVisible;

  return {
    lines,
    cursorRow,
    cursorCol,
    hideCursor,
    scrollOffset: offset,
    inputScroll: inputScrollApplied,
    inputMaxScroll,
    inputRows: inputVisual.length,
    inputHeight,
  };
}
