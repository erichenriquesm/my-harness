import { parseKeyTokens } from "./keySequenceParser.ts";
import type { KeyToken } from "./types/index.ts";
import { ANSI_COMPLETE_SS3_SEQUENCE, ANSI_INCOMPLETE_CSI_SEQUENCE, BRACKETED_PASTE_END, BRACKETED_PASTE_START, ESC } from "../terminalSequences.ts";

const LARGE_CHUNK = 64;

function normalizePaste(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

/**
 * Length of a trailing escape sequence that is not terminated yet, so it can be
 * carried into the next read instead of being parsed as literal text.
 */
function incompleteEscapeLength(text: string): number {
  const esc = text.lastIndexOf(ESC);
  if (esc === -1) return 0;
  const tail = text.slice(esc);
  if (ANSI_INCOMPLETE_CSI_SEQUENCE.test(tail)) return 0;
  if (ANSI_COMPLETE_SS3_SEQUENCE.test(tail)) return 0;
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
        const end = combined.indexOf(BRACKETED_PASTE_END);
        if (end === -1) {
          this.paste = combined;
          return tokens;
        }
        const pasted = normalizePaste(combined.slice(0, end));
        this.paste = null;
        if (pasted.length > 0) tokens.push({ type: "text", text: pasted });
        rest = combined.slice(end + BRACKETED_PASTE_END.length);
        continue;
      }

      const start = rest.indexOf(BRACKETED_PASTE_START);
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

      const after = rest.slice(start + BRACKETED_PASTE_START.length);
      const end = after.indexOf(BRACKETED_PASTE_END);
      if (end === -1) {
        this.paste = after;
        return tokens;
      }
      const pasted = normalizePaste(after.slice(0, end));
      if (pasted.length > 0) tokens.push({ type: "text", text: pasted });
      rest = after.slice(end + BRACKETED_PASTE_END.length);
    }

    return tokens;
  }
}
