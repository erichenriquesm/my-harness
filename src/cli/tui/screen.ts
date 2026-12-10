import { type KeyToken, KeyDecoder } from "../replInput.ts";
import type { Frame } from "./model.ts";
import type { ScreenOptions } from "./types/index.ts";
import { CLEAR_TO_END_OF_LINE, CLEAR_TO_END_OF_SCREEN, ENTER_TUI_SCREEN, EXIT_TUI_SCREEN, HIDE_CURSOR, SHOW_CURSOR, cursorPosition } from "../terminalSequences.ts";

/**
 * Owns the terminal: alternate screen buffer, raw mode, key dispatch and
 * absolute-positioned frame drawing. All UI logic lives above this layer.
 */
export class Screen {
  readonly useColor: boolean;
  private readonly stdin: NodeJS.ReadStream;
  private readonly stdout: NodeJS.WriteStream;
  private started = false;
  private wasRaw = false;
  private keyHandler: ((token: KeyToken) => void) | null = null;
  private resizeHandler: (() => void) | null = null;
  private readonly decoder = new KeyDecoder();

  constructor(options: ScreenOptions = {}) {
    this.stdin = options.stdin ?? process.stdin;
    this.stdout = options.stdout ?? process.stdout;
    this.useColor = options.useColor ?? !process.env.NO_COLOR;
  }

  get rows(): number {
    return this.stdout.rows || 24;
  }

  get cols(): number {
    return this.stdout.columns || 80;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.wasRaw = Boolean(this.stdin.isRaw);
    this.stdin.setRawMode?.(true);
    this.stdin.resume();

    // Alternate buffer, hidden cursor, no autowrap, bracketed paste and the
    // enhanced keyboard protocol used by the classic REPL input. Leave mouse
    // reporting to the terminal so users can select and copy transcript text.
    this.stdout.write(ENTER_TUI_SCREEN);
    this.stdin.on("data", this.onData);
    this.stdout.on("resize", this.onResize);
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.stdin.off("data", this.onData);
    this.stdout.off("resize", this.onResize);
    this.stdout.write(EXIT_TUI_SCREEN);
    if (!this.wasRaw) this.stdin.setRawMode?.(false);
    this.stdin.pause();
  }

  setKeyHandler(handler: ((token: KeyToken) => void) | null): void {
    this.keyHandler = handler;
  }

  setResizeHandler(handler: (() => void) | null): void {
    this.resizeHandler = handler;
  }

  draw(frame: Frame): void {
    if (!this.started) return;

    let out = HIDE_CURSOR;
    for (let index = 0; index < frame.lines.length; index++) {
      out += `${cursorPosition(index + 1, 1)}${frame.lines[index] ?? ""}${CLEAR_TO_END_OF_LINE}`;
    }
    out += CLEAR_TO_END_OF_SCREEN;

    if (!frame.hideCursor && frame.lines.length > 0) {
      const row = Math.min(Math.max(0, frame.cursorRow), frame.lines.length - 1);
      const col = Math.max(0, frame.cursorCol);
      out += `${cursorPosition(row + 1, col + 1)}${SHOW_CURSOR}`;
    }

    this.stdout.write(out);
  }

  private readonly onData = (data: Buffer | string): void => {
    const chunk = typeof data === "string" ? data : data.toString("utf8");
    for (const token of this.decoder.push(chunk)) {
      this.keyHandler?.(token);
    }
  };

  private readonly onResize = (): void => {
    this.resizeHandler?.();
  };
}
