import { type KeyToken, KeyDecoder } from "../replInput.ts";
import type { Frame } from "./model.ts";

export interface ScreenOptions {
  readonly stdin?: NodeJS.ReadStream;
  readonly stdout?: NodeJS.WriteStream;
  readonly useColor?: boolean;
}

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
    // enhanced keyboard protocol used by the classic REPL input. Mouse wheel
    // reporting uses SGR coordinates so trackpads can scroll the transcript.
    this.stdout.write(
      "\x1b[?1049h\x1b[?25l\x1b[?7l\x1b[2J\x1b[H\x1b[?2004h\x1b[>1u\x1b[>4;1m\x1b[?1000h\x1b[?1006h",
    );
    this.stdin.on("data", this.onData);
    this.stdout.on("resize", this.onResize);
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.stdin.off("data", this.onData);
    this.stdout.off("resize", this.onResize);
    this.stdout.write(
      "\x1b[?1000l\x1b[?1006l\x1b[<u\x1b[>4;0m\x1b[?2004l\x1b[?7h\x1b[?25h\x1b[?1049l",
    );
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

    let out = "\x1b[?25l";
    for (let index = 0; index < frame.lines.length; index++) {
      out += `\x1b[${index + 1};1H${frame.lines[index] ?? ""}\x1b[K`;
    }
    out += "\x1b[J";

    if (!frame.hideCursor && frame.lines.length > 0) {
      const row = Math.min(Math.max(0, frame.cursorRow), frame.lines.length - 1);
      const col = Math.max(0, frame.cursorCol);
      out += `\x1b[${row + 1};${col + 1}H\x1b[?25h`;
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
