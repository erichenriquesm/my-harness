import { STYLE } from "./styles.ts";
import { clipPlain, layoutInput, padBetween, paint, truncateAnsi, wrapPlain } from "./textLayout.ts";
import type { Frame, FrameInput, StatusState, StyledLine, Suggestion } from "./types/index.ts";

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

function buildHeader(input: { readonly status: StatusState; readonly cols: number; readonly useColor: boolean }): string[] {
  const { status, cols, useColor } = input;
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

function buildFooter(input: {
  readonly status: StatusState;
  readonly scrollOffset: number;
  readonly cols: number;
  readonly useColor: boolean;
}): string {
  const { status, scrollOffset, cols, useColor } = input;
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

function renderInputLine(input: {
  readonly raw: string;
  readonly prompt: string;
  readonly cols: number;
  readonly useColor: boolean;
}): string {
  const { raw, prompt, cols, useColor } = input;
  if (raw.startsWith(prompt) && prompt.length > 0) {
    const rest = raw.slice(prompt.length);
    const rendered = `${paint(STYLE.accent, prompt, useColor)}${paint(STYLE.user, rest, useColor)}`;
    return truncateAnsi(rendered, cols);
  }
  return truncateAnsi(paint(STYLE.user, raw, useColor), cols);
}

function renderSuggestion(input: { readonly item: Suggestion; readonly cols: number; readonly useColor: boolean }): string {
  const { item, cols, useColor } = input;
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

  const header = buildHeader({ status: input.status, cols, useColor });

  // Input block (or approval modal).
  const modal = input.modal;
  let inputVisual: string[] = [];
  let cursorRowInBlock = 0;
  let cursorColInBlock = 0;

  if (!modal) {
    const layout = layoutInput({
      buffer: input.inputBuffer,
      cursor: input.inputCursor,
      prompt: input.inputPrompt,
      columns: cols,
    });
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
        lines.push(renderSuggestion({ item: suggestions[i]!, cols, useColor }));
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
      lines.push(raw ? renderInputLine({ raw, prompt: input.inputPrompt, cols, useColor }) : "");
    }
  }

  lines.push(paint(STYLE.dim, "─".repeat(cols), useColor));
  lines.push(buildFooter({ status: input.status, scrollOffset: offset, cols, useColor }));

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
