import { SLASH_COMMANDS } from "../slashCommands.ts";
import type { KeyToken, LineBounds, ReadPromptInputOptions, VisualCursorLayout } from "./types/index.ts";
import { KeyDecoder } from "./keyDecoder.ts";
import { computeVisualLayout } from "./visualLayout.ts";
import { stripAnsi } from "./keySequenceParser.ts";
import { DISABLE_PROMPT_INPUT_MODES, ENABLE_PROMPT_INPUT_MODES, cursorDown } from "../terminalSequences.ts";
import { renderPromptInput } from "./promptRenderer.ts";

function getLineBounds(buffer: string, cursor: number): LineBounds {
  const previousNewline = buffer.lastIndexOf("\n", Math.max(0, cursor - 1));
  const start = previousNewline === -1 ? 0 : previousNewline + 1;
  const nextNewline = buffer.indexOf("\n", cursor);
  return { start, end: nextNewline === -1 ? buffer.length : nextNewline };
}

export class TtyPromptReader {
  private readonly stdin: NodeJS.ReadStream;
  private readonly stdout: NodeJS.WriteStream;
  private readonly history: readonly string[];
  private readonly decoder = new KeyDecoder();
  private readonly promptPrefix: string;
  private readonly promptWidth: number;
  private readonly continuationPrefix = "  ";
  private readonly continuationWidth = this.continuationPrefix.length;
  private readonly useColor: boolean;
  private buffer = "";
  private cursor = 0;
  private historyIndex: number;
  private draftBeforeHistory = "";
  private previousCursorRow = 0;
  private wasRaw = false;
  private resolve: ((value: string | null) => void) | null = null;

  constructor(options: ReadPromptInputOptions) {
    this.stdin = options.stdin ?? process.stdin;
    this.stdout = options.stdout ?? process.stdout;
    this.history = options.history ?? [];
    this.historyIndex = this.history.length;
    this.promptPrefix = options.promptPrefix;
    this.promptWidth = stripAnsi(this.promptPrefix).length;
    this.useColor = options.useColor ?? !process.env.NO_COLOR;
  }

  read(): Promise<string | null> {
    this.startTerminal();
    return new Promise((resolve) => {
      this.resolve = resolve;
      this.stdin.on("data", this.onData);
    });
  }

  private startTerminal(): void {
    this.wasRaw = Boolean(this.stdin.isRaw);
    this.stdin.setRawMode?.(true);
    this.stdin.resume();
    this.stdout.write(ENABLE_PROMPT_INPUT_MODES);
    this.render(false);
  }

  private readonly onData = (raw: Buffer | string): void => {
    const chunk = typeof raw === "string" ? raw : raw.toString("utf8");
    for (const token of this.decoder.push(chunk)) {
      if (this.handleToken(token)) return;
    }
    this.render(true);
  };

  private handleToken(token: KeyToken): boolean {
    if (token.type === "submit") return this.handleSubmit();
    if (token.type === "sigint") return this.handleInterrupt();
    if (token.type === "eof") return this.handleEof();
    this.editBuffer(token);
    return false;
  }

  private handleSubmit(): boolean {
    if (this.cursor > 0 && this.buffer[this.cursor - 1] === "\\") {
      this.buffer = `${this.buffer.slice(0, this.cursor - 1)}\n${this.buffer.slice(this.cursor)}`;
      return false;
    }
    this.finish(this.buffer);
    return true;
  }

  private handleInterrupt(): boolean {
    if (this.buffer.length > 0) {
      this.buffer = "";
      this.cursor = 0;
      this.historyIndex = this.history.length;
      this.render(false);
      return false;
    }
    this.render(false);
    this.stdout.write("\r\n");
    this.finish(null);
    return true;
  }

  private handleEof(): boolean {
    if (this.buffer.length > 0) return false;
    this.render(false);
    this.stdout.write("\r\n");
    this.finish(null);
    return true;
  }

  private editBuffer(token: Exclude<KeyToken, { type: "submit" | "sigint" | "eof" }>): void {
    switch (token.type) {
      case "text": this.replaceBeforeCursor(token.text); this.cursor += token.text.length; return;
      case "newline": this.replaceBeforeCursor("\n"); this.cursor += 1; return;
      case "backspace": this.deleteBeforeCursor(); return;
      case "delete": this.deleteAfterCursor(); return;
      case "left": this.cursor = Math.max(0, this.cursor - 1); return;
      case "right": this.cursor = Math.min(this.buffer.length, this.cursor + 1); return;
      case "home": this.cursor = getLineBounds(this.buffer, this.cursor).start; return;
      case "end": this.cursor = getLineBounds(this.buffer, this.cursor).end; return;
      case "clearLine": this.clearLineBeforeCursor(); return;
      case "killToEnd": this.killToLineEnd(); return;
      case "deleteWord": this.deletePreviousWord(); return;
      case "tab": this.completeSlashCommand(); return;
      case "up": this.moveUp(); return;
      case "down": this.moveDown(); return;
      default: return;
    }
  }

  private replaceBeforeCursor(text: string): void {
    this.buffer = `${this.buffer.slice(0, this.cursor)}${text}${this.buffer.slice(this.cursor)}`;
  }

  private deleteBeforeCursor(): void {
    if (this.cursor === 0) return;
    this.buffer = `${this.buffer.slice(0, this.cursor - 1)}${this.buffer.slice(this.cursor)}`;
    this.cursor -= 1;
  }

  private deleteAfterCursor(): void {
    if (this.cursor >= this.buffer.length) return;
    this.buffer = `${this.buffer.slice(0, this.cursor)}${this.buffer.slice(this.cursor + 1)}`;
  }

  private clearLineBeforeCursor(): void {
    const { start } = getLineBounds(this.buffer, this.cursor);
    this.buffer = `${this.buffer.slice(0, start)}${this.buffer.slice(this.cursor)}`;
    this.cursor = start;
  }

  private killToLineEnd(): void {
    const { end } = getLineBounds(this.buffer, this.cursor);
    this.buffer = `${this.buffer.slice(0, this.cursor)}${this.buffer.slice(end)}`;
  }

  private deletePreviousWord(): void {
    const previousText = this.buffer.slice(0, this.cursor);
    const match = /(\S+\s*|\s+)$/.exec(previousText);
    const deleteLength = match?.[0].length ?? 0;
    if (deleteLength === 0) return;
    this.buffer = `${this.buffer.slice(0, this.cursor - deleteLength)}${this.buffer.slice(this.cursor)}`;
    this.cursor -= deleteLength;
  }

  private completeSlashCommand(): void {
    if (this.buffer.includes("\n") || !this.buffer.startsWith("/")) return;
    const matches = SLASH_COMMANDS.map((command) => command.name).filter((name) => name.startsWith(this.buffer));
    if (matches.length !== 1) return;
    this.buffer = `${matches[0]!} `;
    this.cursor = this.buffer.length;
  }

  private moveUp(): void {
    const { start } = getLineBounds(this.buffer, this.cursor);
    if (start > 0) {
      const previousLine = getLineBounds(this.buffer, start - 1);
      this.cursor = Math.min(previousLine.end, previousLine.start + this.cursor - start);
      return;
    }
    if (this.historyIndex <= 0) return;
    if (this.historyIndex === this.history.length) this.draftBeforeHistory = this.buffer;
    this.historyIndex -= 1;
    this.loadHistoryEntry();
  }

  private moveDown(): void {
    const { start, end } = getLineBounds(this.buffer, this.cursor);
    if (end < this.buffer.length) {
      const nextLine = getLineBounds(this.buffer, end + 1);
      this.cursor = Math.min(nextLine.end, nextLine.start + this.cursor - start);
      return;
    }
    if (this.historyIndex >= this.history.length) return;
    this.historyIndex += 1;
    this.loadHistoryEntry();
  }

  private loadHistoryEntry(): void {
    this.buffer = this.historyIndex === this.history.length
      ? this.draftBeforeHistory
      : (this.history[this.historyIndex] ?? "");
    this.cursor = this.buffer.length;
  }

  private render(showSuggestions: boolean): void {
    this.previousCursorRow = renderPromptInput({
      buffer: this.buffer,
      cursor: this.cursor,
      promptPrefix: this.promptPrefix,
      promptWidth: this.promptWidth,
      continuationPrefix: this.continuationPrefix,
      continuationWidth: this.continuationWidth,
      stdout: this.stdout,
      useColor: this.useColor,
      showSuggestions,
      previousCursorRow: this.previousCursorRow,
    });
  }

  private finish(value: string | null): void {
    if (value !== null) this.moveCursorAfterInput();
    this.stdin.off("data", this.onData);
    this.stdout.write(DISABLE_PROMPT_INPUT_MODES);
    if (!this.wasRaw) this.stdin.setRawMode?.(false);
    this.resolve?.(value);
    this.resolve = null;
  }

  private moveCursorAfterInput(): void {
    const layout = this.currentLayout();
    this.render(false);
    const rowsDown = layout.endRow - layout.cursorRow;
    if (rowsDown > 0) this.stdout.write(cursorDown(rowsDown));
    this.stdout.write("\r\n");
  }

  private currentLayout(): VisualCursorLayout {
    return computeVisualLayout({
      buffer: this.buffer,
      cursor: this.cursor,
      promptWidth: this.promptWidth,
      continuationWidth: this.continuationWidth,
      columns: this.stdout.columns || 80,
    });
  }
}
