import type { KeyToken, ParsedEscapeSequence } from "./types/index.ts";
import {
  ANSI_CSI_KEY,
  ANSI_INTERRUPT_KEY,
  ANSI_MODIFIED_CSI_ENTER_KEY,
  ANSI_MODIFIED_ENTER_KEY,
  ANSI_MODIFIED_TILDE_ENTER_KEY,
  ANSI_PLAIN_CSI_ENTER_KEY,
  ANSI_PLAIN_MODIFIED_ENTER_KEY,
  ANSI_SGR_MOUSE_EVENT,
  ANSI_SS3_SEQUENCE_START,
  BRACKETED_PASTE_END,
  BRACKETED_PASTE_START,
  BRACKETED_PASTE_START_LENGTH,
} from "../terminalSequences.ts";

export function parseEscapeSequence(chunk: string, startIndex: number): ParsedEscapeSequence {
  return recognizeBracketedPaste(chunk, startIndex)
    ?? recognizeEnterKey(chunk, startIndex)
    ?? recognizeMouseWheel(chunk, startIndex)
    ?? recognizeUnframedPaste(chunk, startIndex)
    ?? recognizeCsiKey(chunk, startIndex)
    ?? recognizeSs3Key(chunk, startIndex)
    ?? ignoreUnknownEscape(chunk, startIndex);
}

function recognizeBracketedPaste(chunk: string, index: number): ParsedEscapeSequence | undefined {
  if (!chunk.startsWith(BRACKETED_PASTE_START, index)) return undefined;
  const contentStart = index + BRACKETED_PASTE_START_LENGTH;
  const end = chunk.indexOf(BRACKETED_PASTE_END, contentStart);
  const pasted = end === -1 ? chunk.slice(contentStart) : chunk.slice(contentStart, end);
  const text = normalizeNewlines(pasted);
  const tokens: KeyToken[] = text.length > 0 ? [{ type: "text", text }] : [];
  const nextIndex = end === -1 ? chunk.length : end + BRACKETED_PASTE_END.length;
  return { tokens, nextIndex };
}

function recognizeEnterKey(chunk: string, index: number): ParsedEscapeSequence | undefined {
  const remaining = chunk.slice(index);
  const interrupt = ANSI_INTERRUPT_KEY.exec(remaining);
  if (interrupt) return result(interrupt[1] === "3" ? [] : [{ type: "sigint" }], index, interrupt[0].length);

  const submit = ANSI_PLAIN_CSI_ENTER_KEY.exec(remaining) ?? ANSI_PLAIN_MODIFIED_ENTER_KEY.exec(remaining);
  if (submit) return result([{ type: "submit" }], index, submit[0].length);
  const newline = ANSI_MODIFIED_CSI_ENTER_KEY.exec(remaining)
    ?? ANSI_MODIFIED_TILDE_ENTER_KEY.exec(remaining)
    ?? ANSI_MODIFIED_ENTER_KEY.exec(remaining);
  if (newline) return result([{ type: "newline" }], index, newline[0].length);
  return isAltEnter(chunk, index) ? result([{ type: "newline" }], index, 2) : undefined;
}

function isAltEnter(chunk: string, index: number): boolean {
  return chunk[index + 1] === "\r" || chunk[index + 1] === "\n";
}

function recognizeUnframedPaste(chunk: string, index: number): ParsedEscapeSequence | undefined {
  const remainder = chunk.slice(index);
  if (!containsNewline(chunk) || ANSI_SGR_MOUSE_EVENT.test(chunk)) return undefined;
  const pasted = normalizeNewlines(chunk.length > 2 ? chunk : remainder);
  return { tokens: pasted.length > 0 ? [{ type: "text", text: pasted }] : [], nextIndex: chunk.length };
}

function recognizeMouseWheel(chunk: string, index: number): ParsedEscapeSequence | undefined {
  const match = ANSI_SGR_MOUSE_EVENT.exec(chunk.slice(index));
  if (match?.index !== 0) return undefined;
  const button = Number(match[1]);
  const tokens: KeyToken[] = button === 64 ? [{ type: "scrollUp" }] : button === 65 ? [{ type: "scrollDown" }] : [];
  return result(tokens, index, match[0].length);
}

function recognizeCsiKey(chunk: string, index: number): ParsedEscapeSequence | undefined {
  const match = ANSI_CSI_KEY.exec(chunk.slice(index));
  if (!match) return undefined;
  const token = keyFromCsi(match[1] ?? "", match[2]!);
  return result(token ? [token] : [], index, match[0].length);
}

function keyFromCsi(parameters: string, final: string): KeyToken | undefined {
  const keyByFinal: Record<string, KeyToken["type"]> = { A: "up", B: "down", C: "right", D: "left", H: "home", F: "end" };
  const primary = parameters.split(";")[0] ?? "";
  if (keyByFinal[final]) return { type: keyByFinal[final]! } as KeyToken;
  if (final !== "~") return undefined;
  const keyByParameter: Record<string, KeyToken["type"]> = {
    "1": "home", "4": "end", "3": "delete", "5": "pageUp", "6": "pageDown",
  };
  const type = keyByParameter[primary];
  return type ? ({ type } as KeyToken) : undefined;
}

function recognizeSs3Key(chunk: string, index: number): ParsedEscapeSequence | undefined {
  if (!chunk.startsWith(ANSI_SS3_SEQUENCE_START, index) || index + 2 >= chunk.length) return undefined;
  const typeByFinal: Record<string, KeyToken["type"]> = {
    H: "home", F: "end", A: "up", B: "down", C: "right", D: "left",
  };
  const tokenType = typeByFinal[chunk[index + 2]!];
  const tokens: KeyToken[] = tokenType ? [{ type: tokenType } as KeyToken] : [];
  return result(tokens, index, 3);
}

function ignoreUnknownEscape(chunk: string, index: number): ParsedEscapeSequence {
  return { tokens: [], nextIndex: index + (index + 1 < chunk.length ? 2 : 1) };
}

function result(tokens: KeyToken[], index: number, length: number): ParsedEscapeSequence {
  return { tokens, nextIndex: index + length };
}

function containsNewline(text: string): boolean {
  return text.includes("\n") || text.includes("\r");
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}
