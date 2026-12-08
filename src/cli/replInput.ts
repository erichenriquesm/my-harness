import { filterSlashCommands, SLASH_COMMANDS } from "./slashCommands.ts";

export type KeyToken =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "newline" }
  | { readonly type: "submit" }
  | { readonly type: "backspace" }
  | { readonly type: "delete" }
  | { readonly type: "left" }
  | { readonly type: "right" }
  | { readonly type: "up" }
  | { readonly type: "down" }
  | { readonly type: "home" }
  | { readonly type: "end" }
  | { readonly type: "tab" }
  | { readonly type: "pageUp" }
  | { readonly type: "pageDown" }
  | { readonly type: "scrollUp" }
  | { readonly type: "scrollDown" }
  | { readonly type: "clearLine" }
  | { readonly type: "killToEnd" }
  | { readonly type: "deleteWord" }
  | { readonly type: "sigint" }
  | { readonly type: "eof" };

const ANSI_REGEX = /\x1b\[[0-9;?]*[a-zA-Z]/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, "");
}

/**
 * Parses a raw stdin chunk into structured key tokens, supporting Shift+Enter
 * (CSI u / modifyOtherKeys), Alt+Enter, Ctrl+J, bracketed paste, and navigation keys.
 */
export function parseKeyTokens(chunk: string): KeyToken[] {
  const tokens: KeyToken[] = [];
  let i = 0;

  while (i < chunk.length) {
    const ch = chunk[i]!;

    if (ch === "\x1b") {
      // Bracketed paste: \x1b[200~ ... \x1b[201~
      if (chunk.startsWith("\x1b[200~", i)) {
        const start = i + 6;
        const end = chunk.indexOf("\x1b[201~", start);
        const pasted = end === -1 ? chunk.slice(start) : chunk.slice(start, end);
        const normalized = pasted.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
        if (normalized.length > 0) {
          tokens.push({ type: "text", text: normalized });
        }
        i = end === -1 ? chunk.length : end + 6;
        continue;
      }

      // Fallback/direct paste without \x1b[200~ header (e.g. multi-line chunk or terminal pasting raw text containing \n or \r)
      if (chunk.length > 2 && (chunk.includes("\n") || chunk.includes("\r"))) {
        const normalized = chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
        tokens.push({ type: "text", text: normalized });
        i = chunk.length;
        continue;
      }

      // Ctrl+C via CSI u or xterm modifyOtherKeys. Ignore key release events.
      const interrupt = /^\x1b\[(?:99(?::\d*)*;5(?::([123]))?u|27;5;99~)/.exec(chunk.slice(i));
      if (interrupt) {
        if (interrupt[1] !== "3") tokens.push({ type: "sigint" });
        i += interrupt[0].length;
        continue;
      }

      // Plain Enter via CSI u (\x1b[13u or \x1b[13;1u)
      const plainCsiUMatch = /^\x1b\[13(?:;1)?(?::\d+)?u/.exec(chunk.slice(i));
      if (plainCsiUMatch) {
        tokens.push({ type: "submit" });
        i += plainCsiUMatch[0].length;
        continue;
      }

      // Shift/Alt/Ctrl+Enter via CSI u (\x1b[13;2u, \x1b[13;2:1u, ...)
      const csiUMatch = /^\x1b\[13;(?:2|3|5|6)(?::\d+)?u/.exec(chunk.slice(i));
      if (csiUMatch) {
        tokens.push({ type: "newline" });
        i += csiUMatch[0].length;
        continue;
      }

      // Shift/Alt/Ctrl+Enter via CSI ~ variants (\x1b[13;2~)
      const csiTildeMatch = /^\x1b\[13;(?:2|3|5|6)~/.exec(chunk.slice(i));
      if (csiTildeMatch) {
        tokens.push({ type: "newline" });
        i += csiTildeMatch[0].length;
        continue;
      }

      // Plain Enter via xterm modifyOtherKeys (\x1b[27;1;13~)
      const plainModKeysMatch = /^\x1b\[27;1;13~/.exec(chunk.slice(i));
      if (plainModKeysMatch) {
        tokens.push({ type: "submit" });
        i += plainModKeysMatch[0].length;
        continue;
      }

      // Shift/Alt/Ctrl+Enter via xterm modifyOtherKeys (\x1b[27;2;13~, etc.)
      const modKeysMatch = /^\x1b\[27;(?:2|3|5|6);13~/.exec(chunk.slice(i));
      if (modKeysMatch) {
        tokens.push({ type: "newline" });
        i += modKeysMatch[0].length;
        continue;
      }

      // Alt/Option+Enter (\x1b\r or \x1b\n)
      if (chunk[i + 1] === "\r" || chunk[i + 1] === "\n") {
        tokens.push({ type: "newline" });
        i += 2;
        continue;
      }

      // Check if remainder is a paste block or contains newlines without bracketed paste header
      const remainder = chunk.slice(i);
      if (remainder.includes("\n") || remainder.includes("\r")) {
        const normalized = remainder.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
        if (normalized.length > 0) {
          tokens.push({ type: "text", text: normalized });
        }
        i = chunk.length;
        continue;
      }

      // Fallback/direct paste or sequence starting with ESC containing newlines (\n or \r)
      if (chunk.slice(i).includes("\n") || chunk.slice(i).includes("\r")) {
        const normalized = chunk.slice(i).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
        if (normalized.length > 0) {
          tokens.push({ type: "text", text: normalized });
        }
        i = chunk.length;
        continue;
      }

      // SGR mouse events: wheel-up/down scroll the transcript, other mouse
      // events are consumed so their bytes never leak into the input buffer.
      const mouseMatch = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/.exec(chunk.slice(i));
      if (mouseMatch) {
        const button = Number(mouseMatch[1]);
        if (button === 64) tokens.push({ type: "scrollUp" });
        else if (button === 65) tokens.push({ type: "scrollDown" });
        i += mouseMatch[0].length;
        continue;
      }

      // Standard CSI sequences
      const csiMatch = /^\x1b\[([0-9;]*)([A-Za-z~])/.exec(chunk.slice(i));
      if (csiMatch) {
        const params = csiMatch[1] ?? "";
        const primary = params.split(";")[0] ?? "";
        const final = csiMatch[2]!;
        if (final === "A") tokens.push({ type: "up" });
        else if (final === "B") tokens.push({ type: "down" });
        else if (final === "C") tokens.push({ type: "right" });
        else if (final === "D") tokens.push({ type: "left" });
        else if (final === "H" || (final === "~" && primary === "1")) tokens.push({ type: "home" });
        else if (final === "F" || (final === "~" && primary === "4")) tokens.push({ type: "end" });
        else if (final === "~" && primary === "3") tokens.push({ type: "delete" });
        else if (final === "~" && primary === "5") tokens.push({ type: "pageUp" });
        else if (final === "~" && primary === "6") tokens.push({ type: "pageDown" });
        i += csiMatch[0].length;
        continue;
      }

      // SS3 sequences (e.g. \x1bOH, \x1bOF)
      if (chunk[i + 1] === "O" && i + 2 < chunk.length) {
        const final = chunk[i + 2];
        if (final === "H") tokens.push({ type: "home" });
        else if (final === "F") tokens.push({ type: "end" });
        else if (final === "A") tokens.push({ type: "up" });
        else if (final === "B") tokens.push({ type: "down" });
        else if (final === "C") tokens.push({ type: "right" });
        else if (final === "D") tokens.push({ type: "left" });
        i += 3;
        continue;
      }

      // Ignore lone ESC or unknown 2-byte ESC sequence
      i += i + 1 < chunk.length ? 2 : 1;
      continue;
    }

    if (ch === "\r") {
      tokens.push({ type: "submit" });
      i += 1;
      continue;
    }

    if (ch === "\n") {
      tokens.push({ type: "newline" });
      i += 1;
      continue;
    }

    if (ch === "\x7f" || ch === "\x08") {
      tokens.push({ type: "backspace" });
      i += 1;
      continue;
    }

    if (ch === "\t") {
      tokens.push({ type: "tab" });
      i += 1;
      continue;
    }

    if (ch === "\x01") {
      tokens.push({ type: "home" });
      i += 1;
      continue;
    }

    if (ch === "\x05") {
      tokens.push({ type: "end" });
      i += 1;
      continue;
    }

    if (ch === "\x15") {
      tokens.push({ type: "clearLine" });
      i += 1;
      continue;
    }

    if (ch === "\x0b") {
      tokens.push({ type: "killToEnd" });
      i += 1;
      continue;
    }

    if (ch === "\x17") {
      tokens.push({ type: "deleteWord" });
      i += 1;
      continue;
    }

    if (ch === "\x03") {
      tokens.push({ type: "sigint" });
      i += 1;
      continue;
    }

    if (ch === "\x04") {
      tokens.push({ type: "eof" });
      i += 1;
      continue;
    }

    // Skip other control characters
    if (ch.charCodeAt(0) < 32) {
      i += 1;
      continue;
    }

    // Batch consecutive printable characters
    let end = i + 1;
    while (end < chunk.length) {
      const code = chunk.charCodeAt(end);
      if (code < 32 || code === 127) break;
      end += 1;
    }
    tokens.push({ type: "text", text: chunk.slice(i, end) });
    i = end;
  }

  return tokens;
}

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";
const LARGE_CHUNK = 64;

function normalizePaste(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

/**
 * Length of a trailing escape sequence that is not terminated yet, so it can be
 * carried into the next read instead of being parsed as literal text.
 */
function incompleteEscapeLength(text: string): number {
  const esc = text.lastIndexOf("\x1b");
  if (esc === -1) return 0;
  const tail = text.slice(esc);
  if (/^\x1b\[[0-9;:?<>=]*[A-Za-z~]/.test(tail)) return 0;
  if (/^\x1bO[\s\S]/.test(tail)) return 0;
  if (tail.length >= 2 && tail[1] !== "[" && tail[1] !== "O") return 0;
  return tail.length;
}

/**
 * A chunk with CRLF or a large run of text containing line breaks is a paste,
 * not interactive typing. Treating it as text (instead of an Enter key) avoids
 * accidentally submitting a multi-line paste to the model.
 */
function looksLikeRawPaste(chunk: string): boolean {
  if (chunk.includes("\r\n")) return true;
  return chunk.length >= LARGE_CHUNK && (chunk.includes("\n") || chunk.includes("\r"));
}

/**
 * Stateful key decoder. It keeps bracketed-paste state across stdin reads so a
 * paste split over multiple chunks is always inserted as text and never
 * interpreted as a submit. It also recognizes raw (unbracketed) pastes, which
 * some terminals emit, and mouse-wheel scrolling.
 */
export class KeyDecoder {
  private paste: string | null = null;
  private carry = "";

  push(chunk: string): KeyToken[] {
    const tokens: KeyToken[] = [];
    let rest = this.carry + chunk;
    this.carry = "";

    // When not inside a paste, hold an unterminated trailing escape sequence
    // (e.g. a split Shift+Enter CSI-u or a split paste marker) for the next
    // read instead of leaking its bytes into the input buffer.
    if (this.paste === null) {
      const hold = incompleteEscapeLength(rest);
      if (hold > 0) {
        this.carry = rest.slice(-hold);
        rest = rest.slice(0, -hold);
      }
    }

    while (rest.length > 0) {
      if (this.paste !== null) {
        const combined = this.paste + rest;
        const end = combined.indexOf(PASTE_END);
        if (end === -1) {
          this.paste = combined;
          return tokens;
        }
        const pasted = normalizePaste(combined.slice(0, end));
        this.paste = null;
        if (pasted.length > 0) tokens.push({ type: "text", text: pasted });
        rest = combined.slice(end + PASTE_END.length);
        continue;
      }

      const start = rest.indexOf(PASTE_START);
      if (start === -1) {
        if (looksLikeRawPaste(rest)) {
          const pasted = normalizePaste(rest);
          if (pasted.length > 0) tokens.push({ type: "text", text: pasted });
        } else {
          tokens.push(...parseKeyTokens(rest));
        }
        return tokens;
      }

      if (start > 0) tokens.push(...parseKeyTokens(rest.slice(0, start)));

      const after = rest.slice(start + PASTE_START.length);
      const end = after.indexOf(PASTE_END);
      if (end === -1) {
        this.paste = after;
        return tokens;
      }
      const pasted = normalizePaste(after.slice(0, end));
      if (pasted.length > 0) tokens.push({ type: "text", text: pasted });
      rest = after.slice(end + PASTE_END.length);
    }

    return tokens;
  }
}

export interface VisualCursorLayout {
  readonly cursorRow: number;
  readonly cursorCol: number;
  readonly endRow: number;
}

/**
 * Computes 0-based visual row/column for the cursor and the last row of the input block,
 * accounting for line wrapping at `columns`.
 */
export function computeVisualLayout(
  buffer: string,
  cursor: number,
  promptWidth: number,
  continuationWidth: number,
  columns: number,
): VisualCursorLayout {
  const safeCols = Math.max(10, columns);
  const lines = buffer.split("\n");
  let offset = 0;
  let currentRow = 0;
  let cursorRow = 0;
  let cursorCol = 0;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]!;
    const prefixW = idx === 0 ? promptWidth : continuationWidth;
    const totalLen = prefixW + line.length;
    const visualRows = Math.max(1, Math.ceil(Math.max(1, totalLen) / safeCols));

    if (cursor >= offset && cursor <= offset + line.length) {
      const colInLine = prefixW + (cursor - offset);
      if (colInLine > 0 && colInLine % safeCols === 0 && cursor === offset + line.length) {
        cursorRow = currentRow + Math.floor((colInLine - 1) / safeCols);
        cursorCol = safeCols - 1;
      } else {
        cursorRow = currentRow + Math.floor(colInLine / safeCols);
        cursorCol = colInLine % safeCols;
      }
    }

    if (idx === lines.length - 1) {
      const endRow = currentRow + Math.floor(Math.max(0, totalLen - 1) / safeCols);
      return { cursorRow, cursorCol, endRow };
    }

    currentRow += visualRows;
    offset += line.length + 1;
  }

  return { cursorRow, cursorCol, endRow: currentRow };
}

export interface ReadPromptInputOptions {
  readonly promptPrefix: string;
  readonly stdin?: NodeJS.ReadStream;
  readonly stdout?: NodeJS.WriteStream;
  readonly history?: readonly string[];
  readonly useColor?: boolean;
}

function getLineBounds(buffer: string, cursor: number): { start: number; end: number } {
  const prevNl = buffer.lastIndexOf("\n", Math.max(0, cursor - 1));
  const start = prevNl === -1 ? 0 : prevNl + 1;
  const nextNl = buffer.indexOf("\n", cursor);
  const end = nextNl === -1 ? buffer.length : nextNl;
  return { start, end };
}

/**
 * Reads a possibly multi-line prompt input in raw TTY mode with Shift+Enter newline support
 * and scroll-safe slash command suggestions below the prompt.
 */
export async function readTtyPromptInput(options: ReadPromptInputOptions): Promise<string | null> {
  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;
  const useColor = options.useColor ?? !process.env.NO_COLOR;
  const promptPrefix = options.promptPrefix;
  const promptWidth = stripAnsi(promptPrefix).length;
  const continuationPrefix = "  ";
  const continuationWidth = continuationPrefix.length;
  const history = options.history ?? [];

  let buffer = "";
  let cursor = 0;
  let historyIndex = history.length;
  let draftBeforeHistory = "";
  let prevCursorRow = 0;
  const decoder = new KeyDecoder();

  const render = (showSuggestions: boolean) => {
    const columns = stdout.columns || 80;
    const lines = buffer.split("\n");
    const renderedInput = lines
      .map((line, idx) => `${idx === 0 ? promptPrefix : continuationPrefix}${line}`)
      .join("\n");

    const layout = computeVisualLayout(buffer, cursor, promptWidth, continuationWidth, columns);
    const suggestions =
      showSuggestions && !buffer.includes("\n") && buffer.startsWith("/")
        ? filterSlashCommands(buffer)
        : [];
    const suggestionLines = suggestions.map((item) =>
      useColor
        ? `  \x1b[36m${item.usage.padEnd(22)}\x1b[0m \x1b[90m${item.description}\x1b[0m`
        : `  ${item.usage.padEnd(22)} ${item.description}`,
    );

    let out = "";
    if (prevCursorRow > 0) {
      out += `\x1b[${prevCursorRow}A`;
    }
    out += `\r\x1b[J${renderedInput}`;

    if (suggestionLines.length > 0) {
      out += `\n${suggestionLines.join("\n")}`;
    }

    const totalEndRow = layout.endRow + suggestionLines.length;
    const rowsUp = totalEndRow - layout.cursorRow;
    if (rowsUp > 0) {
      out += `\x1b[${rowsUp}A`;
    }
    out += `\x1b[${layout.cursorCol + 1}G`;

    stdout.write(out);
    prevCursorRow = layout.cursorRow;
  };

  const wasRaw = Boolean(stdin.isRaw);
  stdin.setRawMode?.(true);
  stdin.resume();
  stdout.write("\x1b[?2004h\x1b[>1u\x1b[>4;1m");
  render(false);

  return await new Promise<string | null>((resolve) => {
    const cleanup = () => {
      stdin.off("data", onData);
      stdout.write("\x1b[<u\x1b[>4;0m\x1b[?2004l");
      if (!wasRaw) {
        stdin.setRawMode?.(false);
      }
    };

    const finishSubmit = () => {
      // Clear any suggestions and move cursor to the line after the input block
      const columns = stdout.columns || 80;
      const layout = computeVisualLayout(buffer, cursor, promptWidth, continuationWidth, columns);
      render(false);
      const rowsDown = layout.endRow - layout.cursorRow;
      if (rowsDown > 0) {
        stdout.write(`\x1b[${rowsDown}B`);
      }
      stdout.write("\r\n");
      cleanup();
      resolve(buffer);
    };

    const onData = (raw: Buffer | string) => {
      const chunk = typeof raw === "string" ? raw : raw.toString("utf8");
      const tokens = decoder.push(chunk);

      for (const token of tokens) {
        switch (token.type) {
          case "submit":
            if (cursor > 0 && buffer[cursor - 1] === "\\") {
              buffer = `${buffer.slice(0, cursor - 1)}\n${buffer.slice(cursor)}`;
              break;
            }
            finishSubmit();
            return;

          case "sigint":
            if (buffer.length > 0) {
              buffer = "";
              cursor = 0;
              historyIndex = history.length;
              render(false);
              continue;
            }
            render(false);
            stdout.write("\r\n");
            cleanup();
            resolve(null);
            return;

          case "eof":
            if (buffer.length === 0) {
              render(false);
              stdout.write("\r\n");
              cleanup();
              resolve(null);
              return;
            }
            break;

          case "newline":
            buffer = `${buffer.slice(0, cursor)}\n${buffer.slice(cursor)}`;
            cursor += 1;
            break;

          case "text":
            buffer = `${buffer.slice(0, cursor)}${token.text}${buffer.slice(cursor)}`;
            cursor += token.text.length;
            break;

          case "backspace":
            if (cursor > 0) {
              buffer = `${buffer.slice(0, cursor - 1)}${buffer.slice(cursor)}`;
              cursor -= 1;
            }
            break;

          case "delete":
            if (cursor < buffer.length) {
              buffer = `${buffer.slice(0, cursor)}${buffer.slice(cursor + 1)}`;
            }
            break;

          case "left":
            if (cursor > 0) cursor -= 1;
            break;

          case "right":
            if (cursor < buffer.length) cursor += 1;
            break;

          case "home":
            cursor = getLineBounds(buffer, cursor).start;
            break;

          case "end":
            cursor = getLineBounds(buffer, cursor).end;
            break;

          case "clearLine": {
            const { start } = getLineBounds(buffer, cursor);
            buffer = `${buffer.slice(0, start)}${buffer.slice(cursor)}`;
            cursor = start;
            break;
          }

          case "killToEnd": {
            const { end } = getLineBounds(buffer, cursor);
            buffer = `${buffer.slice(0, cursor)}${buffer.slice(end)}`;
            break;
          }

          case "deleteWord": {
            const before = buffer.slice(0, cursor);
            const match = /(\S+\s*|\s+)$/.exec(before);
            const deleteLen = match ? match[0].length : 0;
            if (deleteLen > 0) {
              buffer = `${buffer.slice(0, cursor - deleteLen)}${buffer.slice(cursor)}`;
              cursor -= deleteLen;
            }
            break;
          }

          case "tab": {
            if (!buffer.includes("\n") && buffer.startsWith("/")) {
              const hits = SLASH_COMMANDS.map((c) => c.name).filter((name) => name.startsWith(buffer));
              if (hits.length === 1) {
                buffer = `${hits[0]!} `;
                cursor = buffer.length;
              }
            }
            break;
          }

          case "up": {
            const { start } = getLineBounds(buffer, cursor);
            if (start > 0) {
              const colInLine = cursor - start;
              const prevBounds = getLineBounds(buffer, start - 1);
              cursor = Math.min(prevBounds.end, prevBounds.start + colInLine);
            } else if (history.length > 0 && historyIndex > 0) {
              if (historyIndex === history.length) {
                draftBeforeHistory = buffer;
              }
              historyIndex -= 1;
              buffer = history[historyIndex] ?? "";
              cursor = buffer.length;
            }
            break;
          }

          case "down": {
            const { start, end } = getLineBounds(buffer, cursor);
            if (end < buffer.length) {
              const colInLine = cursor - start;
              const nextBounds = getLineBounds(buffer, end + 1);
              cursor = Math.min(nextBounds.end, nextBounds.start + colInLine);
            } else if (historyIndex < history.length) {
              historyIndex += 1;
              buffer = historyIndex === history.length ? draftBeforeHistory : (history[historyIndex] ?? "");
              cursor = buffer.length;
            }
            break;
          }
        }
      }

      render(true);
    };

    stdin.on("data", onData);
  });
}
