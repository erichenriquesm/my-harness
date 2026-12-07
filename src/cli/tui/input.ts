import { type KeyToken } from "../replInput.ts";
import { filterSlashCommands, SLASH_COMMANDS, type SlashCommandInfo } from "../slashCommands.ts";
import { sanitizeText } from "./model.ts";

function lineBounds(buffer: string, cursor: number): { start: number; end: number } {
  const previous = buffer.lastIndexOf("\n", Math.max(0, cursor - 1));
  const start = previous === -1 ? 0 : previous + 1;
  const next = buffer.indexOf("\n", cursor);
  const end = next === -1 ? buffer.length : next;
  return { start, end };
}

/**
 * Stateful multi-line input buffer for the TUI. It consumes the same key
 * tokens as the classic REPL so editing behaves consistently.
 */
export class InputEditor {
  buffer = "";
  cursor = 0;
  suggestions: readonly SlashCommandInfo[] = [];

  private historyIndex: number;
  private draft = "";

  constructor(private readonly history: readonly string[] = []) {
    this.historyIndex = history.length;
  }

  handle(token: KeyToken): "submit" | "cancel" | "none" {
    switch (token.type) {
      case "submit":
        if (this.cursor > 0 && this.buffer[this.cursor - 1] === "\\") {
          this.buffer = `${this.buffer.slice(0, this.cursor - 1)}\n${this.buffer.slice(this.cursor)}`;
          break;
        }
        return "submit";

      case "sigint":
        if (this.buffer.length > 0) {
          this.buffer = "";
          this.cursor = 0;
          this.historyIndex = this.history.length;
          break;
        }
        return "cancel";

      case "eof":
        if (this.buffer.length === 0) return "cancel";
        break;

      case "newline":
        this.insert("\n");
        break;

      case "text":
        this.insert(token.text);
        break;

      case "backspace":
        if (this.cursor > 0) {
          this.buffer = `${this.buffer.slice(0, this.cursor - 1)}${this.buffer.slice(this.cursor)}`;
          this.cursor -= 1;
        }
        break;

      case "delete":
        if (this.cursor < this.buffer.length) {
          this.buffer = `${this.buffer.slice(0, this.cursor)}${this.buffer.slice(this.cursor + 1)}`;
        }
        break;

      case "left":
        if (this.cursor > 0) this.cursor -= 1;
        break;

      case "right":
        if (this.cursor < this.buffer.length) this.cursor += 1;
        break;

      case "home":
        this.cursor = lineBounds(this.buffer, this.cursor).start;
        break;

      case "end":
        this.cursor = lineBounds(this.buffer, this.cursor).end;
        break;

      case "clearLine": {
        const { start } = lineBounds(this.buffer, this.cursor);
        this.buffer = `${this.buffer.slice(0, start)}${this.buffer.slice(this.cursor)}`;
        this.cursor = start;
        break;
      }

      case "killToEnd": {
        const { end } = lineBounds(this.buffer, this.cursor);
        this.buffer = `${this.buffer.slice(0, this.cursor)}${this.buffer.slice(end)}`;
        break;
      }

      case "deleteWord": {
        const before = this.buffer.slice(0, this.cursor);
        const match = /(\S+\s*|\s+)$/.exec(before);
        const amount = match ? match[0].length : 0;
        if (amount > 0) {
          this.buffer = `${this.buffer.slice(0, this.cursor - amount)}${this.buffer.slice(this.cursor)}`;
          this.cursor -= amount;
        }
        break;
      }

      case "tab": {
        if (!this.buffer.includes("\n") && this.buffer.startsWith("/")) {
          const hits = SLASH_COMMANDS.map((command) => command.name).filter((name) => name.startsWith(this.buffer));
          if (hits.length === 1) {
            const completed = `${hits[0]} `;
            this.buffer = completed;
            this.cursor = completed.length;
          }
        }
        break;
      }

      case "up": {
        const { start } = lineBounds(this.buffer, this.cursor);
        if (start > 0) {
          const column = this.cursor - start;
          const previous = lineBounds(this.buffer, start - 1);
          this.cursor = Math.min(previous.end, previous.start + column);
        } else if (this.history.length > 0 && this.historyIndex > 0) {
          if (this.historyIndex === this.history.length) this.draft = this.buffer;
          this.historyIndex -= 1;
          this.buffer = this.history[this.historyIndex] ?? "";
          this.cursor = this.buffer.length;
        }
        break;
      }

      case "down": {
        const { start, end } = lineBounds(this.buffer, this.cursor);
        if (end < this.buffer.length) {
          const column = this.cursor - start;
          const next = lineBounds(this.buffer, end + 1);
          this.cursor = Math.min(next.end, next.start + column);
        } else if (this.historyIndex < this.history.length) {
          this.historyIndex += 1;
          this.buffer = this.historyIndex === this.history.length
            ? this.draft
            : (this.history[this.historyIndex] ?? "");
          this.cursor = this.buffer.length;
        }
        break;
      }

      case "pageUp":
      case "pageDown":
      case "scrollUp":
      case "scrollDown":
        break;
    }

    this.suggestions = !this.buffer.includes("\n") && this.buffer.startsWith("/")
      ? filterSlashCommands(this.buffer)
      : [];
    return "none";
  }

  private insert(text: string): void {
    const clean = sanitizeText(text);
    this.buffer = `${this.buffer.slice(0, this.cursor)}${clean}${this.buffer.slice(this.cursor)}`;
    this.cursor += clean.length;
  }
}
