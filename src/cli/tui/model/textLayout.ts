import { STYLE } from "./styles.ts";
import { ANSI_CONTROL_SEQUENCE, ANSI_RESET, ANSI_STYLE_AT_START, ESC, TERMINAL_CONTROL_CHARACTERS, styleText } from "../../terminalSequences.ts";
import type { InputLayout, InputLayoutRequest } from "./types/index.ts";

function displayChars(text: string): string[] {
  return Array.from(text);
}

/**
 * Remove terminal escape sequences and control characters from untrusted text
 * (model output, tool diffs, pasted input) before it reaches the screen.
 */
export function sanitizeText(text: string): string {
  return text.replace(ANSI_CONTROL_SEQUENCE, "").replace(TERMINAL_CONTROL_CHARACTERS, "");
}

/** Visible width of a string, ignoring SGR sequences. */
export function visibleWidth(text: string): number {
  return displayChars(text.replace(ANSI_CONTROL_SEQUENCE, "")).length;
}

/** Paint a line with an SGR code when color is enabled. */
export function paint(style: string | undefined, text: string, useColor: boolean): string {
  if (!useColor || !style || text.length === 0) return text;
  return styleText(style, text);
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
    if (text[i] === ESC) {
      const match = ANSI_STYLE_AT_START.exec(text.slice(i));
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
  return `${out}…${ANSI_RESET}`;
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


/**
 * Lay out the multi-line input block and the cursor in one pass, so the drawn
 * rows and the reported cursor position can never disagree. Wrapping mirrors
 * terminal behavior: the prompt only prefixes the first visual row, while
 * continuation logical lines are indented to keep text aligned.
 */
export function layoutInput(request: InputLayoutRequest): InputLayout {
  const { buffer, cursor, prompt } = request;
  const cols = request.columns;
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
