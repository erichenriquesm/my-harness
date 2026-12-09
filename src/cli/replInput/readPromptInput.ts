import { filterSlashCommands, SLASH_COMMANDS } from "../slashCommands.ts";
import { KeyDecoder } from "./keyDecoder.ts";
import { computeVisualLayout } from "./visualLayout.ts";
import { stripAnsi } from "./keySequenceParser.ts";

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
