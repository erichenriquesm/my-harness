import type { KeyToken } from "./keyToken.ts";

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
