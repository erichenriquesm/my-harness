import type { KeyToken } from "./types/index.ts";
import {
  ANSI_CONTROL_SEQUENCE, CONTROL_BACKSPACE, CONTROL_CLEAR_LINE, CONTROL_DELETE,
  CONTROL_DELETE_WORD, CONTROL_EOF, CONTROL_END, CONTROL_HOME, CONTROL_INTERRUPT,
  CONTROL_KILL_TO_END, CONTROL_TAB, ESC,
} from "../terminalSequences.ts";
import { parseEscapeSequence } from "./escapeSequenceParser.ts";

export function stripAnsi(text: string): string {
  return text.replace(ANSI_CONTROL_SEQUENCE, "");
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

    if (ch === ESC) {
      const parsed = parseEscapeSequence(chunk, i);
      tokens.push(...parsed.tokens);
      i = parsed.nextIndex;
      continue;
    }

    const token = parseSimpleToken(ch);
    if (token) {
      tokens.push(token);
      i += 1;
      continue;
    }
    if (isControlCharacter(ch)) {
      i += 1;
      continue;
    }
    const text = readPrintableBatch(chunk, i);
    tokens.push({ type: "text", text });
    i += text.length;
  }

  return tokens;
}

function parseSimpleToken(char: string): KeyToken | undefined {
  switch (char) {
    case "\r": return { type: "submit" };
    case "\n": return { type: "newline" };
    case CONTROL_DELETE:
    case CONTROL_BACKSPACE: return { type: "backspace" };
    case CONTROL_TAB: return { type: "tab" };
    case CONTROL_HOME: return { type: "home" };
    case CONTROL_END: return { type: "end" };
    case CONTROL_CLEAR_LINE: return { type: "clearLine" };
    case CONTROL_KILL_TO_END: return { type: "killToEnd" };
    case CONTROL_DELETE_WORD: return { type: "deleteWord" };
    case CONTROL_INTERRUPT: return { type: "sigint" };
    case CONTROL_EOF: return { type: "eof" };
    default: return undefined;
  }
}

function isControlCharacter(char: string): boolean {
  const code = char.charCodeAt(0);
  return code < 32 || code === 127;
}

function readPrintableBatch(chunk: string, startIndex: number): string {
  let endIndex = startIndex + 1;
  while (endIndex < chunk.length && !isControlCharacter(chunk[endIndex]!)) endIndex += 1;
  return chunk.slice(startIndex, endIndex);
}
