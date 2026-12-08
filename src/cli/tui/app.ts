import { Writable } from "node:stream";
import type { ApprovalRequest } from "../../core/types.ts";
import { stripAnsi } from "../replInput.ts";
import { InputEditor } from "./input.ts";
import {
  type ApprovalModal,
  buildFrame,
  paint,
  STYLE,
  type StatusState,
  Transcript,
} from "./model.ts";
import { Screen } from "./screen.ts";

export type ApprovalDecision = "approve" | "approve_session" | "deny";

export interface TuiAppOptions {
  readonly stdin?: NodeJS.ReadStream;
  readonly stdout?: NodeJS.WriteStream;
  readonly useColor?: boolean;
  readonly status: StatusState;
}

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;
const RENDER_INTERVAL_MS = 16;

/**
 * High-level TUI controller: owns the transcript, input editor, status bar,
 * approval modal and render loop. The agent runtime only knows the UiRenderer
 * adapter that forwards events here.
 */
export class TuiApp {
  readonly transcript = new Transcript();
  private readonly screen: Screen;
  private readonly stdout: NodeJS.WriteStream;
  private readonly sink: NodeJS.WriteStream;
  private status: StatusState;
  private editor: InputEditor | null = null;
  private inputResolve: ((value: string | null) => void) | null = null;
  private inputPrompt = "❯ ";
  private recordHistory = true;
  private readonly history: string[] = [];
  private scrollOffset = 0;
  private inputScroll = 0;
  private inputMaxScroll = 0;
  private inputRows = 0;
  private inputHeight = 1;
  private modal: ApprovalModal | null = null;
  private approvalResolve: ((decision: ApprovalDecision) => void) | null = null;
  private abortHandler: (() => void) | null = null;
  private spinnerTimer: ReturnType<typeof setInterval> | null = null;
  private spinnerIndex = 0;
  private renderTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(options: TuiAppOptions) {
    this.screen = new Screen({
      stdin: options.stdin,
      stdout: options.stdout,
      useColor: options.useColor,
    });
    this.stdout = options.stdout ?? process.stdout;
    this.status = options.status;
    this.sink = new Writable({
      write: (chunk: Buffer | string, _encoding: BufferEncoding, callback: (error?: Error | null) => void) => {
        this.transcript.addSinkChunk(String(chunk));
        this.requestRender();
        callback();
      },
    }) as unknown as NodeJS.WriteStream;
  }

  get rows(): number {
    return this.screen.rows;
  }

  get cols(): number {
    return this.screen.cols;
  }

  get isReadingInput(): boolean {
    return this.inputResolve !== null;
  }

  start(): void {
    if (this.stopped) return;
    this.screen.start();
    this.screen.setKeyHandler((token) => this.handleKey(token));
    this.screen.setResizeHandler(() => this.renderNow());
    this.renderNow();
  }

  stop(options: { printTranscript?: boolean } = {}): void {
    if (this.stopped) return;
    this.stopped = true;
    this.stopSpinner();
    if (this.renderTimer) {
      clearTimeout(this.renderTimer);
      this.renderTimer = null;
    }
    const approval = this.approvalResolve;
    this.approvalResolve = null;
    this.modal = null;
    approval?.("deny");
    const input = this.inputResolve;
    this.inputResolve = null;
    input?.(null);
    this.screen.stop();
    if (options.printTranscript !== false) this.dumpTranscript();
  }

  setStatus(partial: Partial<StatusState>): void {
    this.status = { ...this.status, ...partial };
    this.requestRender();
  }

  setBusy(label: string | undefined): void {
    if (label === this.status.busy) return;
    this.status = {
      ...this.status,
      busy: label,
      spinner: label ? SPINNER_FRAMES[this.spinnerIndex] : undefined,
    };
    if (label) this.startSpinner();
    else this.stopSpinner();
    this.renderNow();
  }

  setAbortHandler(handler: (() => void) | null): void {
    this.abortHandler = handler;
  }

  interrupt(): void {
    this.handleKey({ type: "sigint" });
  }

  slashStdout(): NodeJS.WriteStream {
    return this.sink;
  }

  flushSink(): void {
    this.transcript.flushSink();
    this.renderNow();
  }

  readLine(prompt: string, options: { recordHistory?: boolean } = {}): Promise<string | null> {
    if (this.inputResolve) return Promise.reject(new Error("readLine already in progress"));
    this.inputPrompt = this.normalizePrompt(prompt);
    this.recordHistory = options.recordHistory ?? true;
    this.editor = new InputEditor(this.history);
    this.scrollOffset = 0;
    this.inputScroll = 0;
    return new Promise<string | null>((resolve) => {
      this.inputResolve = resolve;
      this.renderNow();
    });
  }

  async ask(question: string): Promise<string> {
    const answer = await this.readLine(question, { recordHistory: false });
    return answer ?? "";
  }

  requestApproval(request: ApprovalRequest): Promise<ApprovalDecision> {
    const source = request.agentLabel ? `${request.agentLabel} → ${request.toolName}` : request.toolName;
    this.modal = {
      title: `Approval required · ${source}`,
      lines: [`Reason: ${request.reason}`, `Command: ${request.commandPreview}`],
      hint: "[y] allow once · [a] always this session · [n] deny",
    };
    return new Promise<ApprovalDecision>((resolve) => {
      this.approvalResolve = resolve;
      this.renderNow();
    });
  }

  resetScroll(): void {
    this.scrollOffset = 0;
  }

  scrollBy(delta: number): void {
    // The upper bound depends on the current viewport height, which the frame
    // builder knows exactly. Apply a lower bound here and let renderNow sync
    // the clamped offset back so repeated scrolling never builds a dead zone.
    this.scrollOffset = Math.max(0, this.scrollOffset + delta);
    this.renderNow();
  }

  renderNow(): void {
    if (this.stopped) return;
    const frame = buildFrame({
      rows: this.screen.rows,
      cols: this.screen.cols,
      useColor: this.screen.useColor,
      transcript: this.transcript.lines,
      partial: this.transcript.getPartial() ?? undefined,
      status: this.status,
      inputBuffer: this.editor?.buffer ?? "",
      inputCursor: this.editor?.cursor ?? 0,
      inputPrompt: this.inputPrompt,
      inputActive: this.inputResolve !== null,
      scrollOffset: this.scrollOffset,
      inputScroll: this.inputScroll,
      suggestions: this.editor?.suggestions ?? [],
      modal: this.modal ?? undefined,
    });
    this.scrollOffset = frame.scrollOffset;
    this.inputScroll = frame.inputScroll;
    this.inputMaxScroll = frame.inputMaxScroll;
    this.inputRows = frame.inputRows;
    this.inputHeight = frame.inputHeight;
    this.screen.draw(frame);
  }

  requestRender(): void {
    if (this.stopped || this.renderTimer) return;
    this.renderTimer = setTimeout(() => {
      this.renderTimer = null;
      this.renderNow();
    }, RENDER_INTERVAL_MS);
  }

  private normalizePrompt(prompt: string): string {
    const clean = stripAnsi(prompt).replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
    const max = Math.max(4, Math.min(60, this.screen.cols - 8));
    const text = clean.length > max ? `${clean.slice(0, max - 3)}...` : clean;
    return text.length === 0 ? "❯ " : `${text} `;
  }

  private pageStep(): number {
    return Math.max(1, this.screen.rows - 8);
  }

  private startSpinner(): void {
    if (this.spinnerTimer) return;
    this.spinnerTimer = setInterval(() => {
      this.spinnerIndex = (this.spinnerIndex + 1) % SPINNER_FRAMES.length;
      this.status = { ...this.status, spinner: SPINNER_FRAMES[this.spinnerIndex] };
      this.renderNow();
    }, 90);
  }

  private stopSpinner(): void {
    if (this.spinnerTimer) {
      clearInterval(this.spinnerTimer);
      this.spinnerTimer = null;
    }
  }

  private handleKey(token: Parameters<InputEditor["handle"]>[0]): void {
    if (this.modal) {
      this.handleModalKey(token);
      return;
    }
    if (this.inputResolve) {
      this.handleInputKey(token);
      return;
    }
    this.handleBusyKey(token);
  }

  private handleBusyKey(token: Parameters<InputEditor["handle"]>[0]): void {
    if (token.type === "pageUp") {
      this.scrollBy(this.pageStep());
    } else if (token.type === "pageDown") {
      this.scrollBy(-this.pageStep());
    } else if (token.type === "scrollUp") {
      this.scrollBy(3);
    } else if (token.type === "scrollDown") {
      this.scrollBy(-3);
    } else if (token.type === "sigint" || token.type === "eof") {
      this.abortHandler?.();
    }
  }

  private handleInputKey(token: Parameters<InputEditor["handle"]>[0]): void {
    if (!this.editor) return;
    if (token.type === "pageUp") {
      if (this.scrollInput(1, Math.max(1, this.inputHeight - 1))) return;
      this.scrollBy(this.pageStep());
      return;
    }
    if (token.type === "pageDown") {
      if (this.scrollInput(-1, Math.max(1, this.inputHeight - 1))) return;
      this.scrollBy(-this.pageStep());
      return;
    }
    if (token.type === "scrollUp") {
      if (this.scrollInput(1, 3)) return;
      this.scrollBy(3);
      return;
    }
    if (token.type === "scrollDown") {
      if (this.scrollInput(-1, 3)) return;
      this.scrollBy(-3);
      return;
    }

    // Any edit or cursor move snaps the input window back to the cursor.
    this.inputScroll = 0;

    const result = this.editor.handle(token);
    if (result === "submit") {
      this.finishInput(this.editor.buffer);
      return;
    }
    if (result === "cancel") {
      this.finishInput(null);
      return;
    }
    this.requestRender();
  }

  /**
   * Pans the input window when the draft is taller than its visible area.
   * Returns false when the draft has nothing more to scroll in that direction,
   * so the caller can fall back to scrolling the transcript.
   */
  private scrollInput(direction: 1 | -1, step: number): boolean {
    if (this.inputRows <= this.inputHeight) return false;
    if (direction > 0 && this.inputScroll >= this.inputMaxScroll) return false;
    if (direction < 0 && this.inputScroll <= 0) return false;
    this.inputScroll = Math.max(0, this.inputScroll + direction * step);
    this.renderNow();
    return true;
  }

  private handleModalKey(token: Parameters<InputEditor["handle"]>[0]): void {
    let decision: ApprovalDecision | null = null;

    if (token.type === "sigint") this.abortHandler?.();

    if (token.type === "text") {
      const key = token.text.trim().toLowerCase();
      if (key === "a" || key === "always" || key === "sempre") decision = "approve_session";
      else if (key === "y" || key === "yes" || key === "s" || key === "sim") decision = "approve";
      else if (key === "n" || key === "no" || key === "nao" || key === "não") decision = "deny";
    } else if (token.type === "submit" || token.type === "sigint" || token.type === "eof") {
      decision = "deny";
    }

    if (!decision) return;
    const resolve = this.approvalResolve;
    this.approvalResolve = null;
    this.modal = null;
    this.renderNow();
    resolve?.(decision);
  }

  private finishInput(value: string | null): void {
    const resolve = this.inputResolve;
    this.inputResolve = null;
    if (value !== null && this.recordHistory && value.trim().length > 0) {
      if (this.history[this.history.length - 1] !== value) this.history.push(value);
    }
    this.editor = null;
    resolve?.(value);
    this.renderNow();
  }

  private dumpTranscript(): void {
    const lines = this.transcript.lines;
    const partial = this.transcript.getPartial();
    if (lines.length === 0 && !partial) return;
    const useColor = this.screen.useColor;
    const out: string[] = ["", paint(STYLE.dim, "── transcript ──", useColor)];
    for (const line of lines) out.push(paint(line.style, line.text, useColor));
    if (partial) out.push(paint(partial.style, partial.text, useColor));
    this.stdout.write(`${out.join("\n")}\n`);
  }
}
