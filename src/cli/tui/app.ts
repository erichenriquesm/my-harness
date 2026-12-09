import { Writable } from "node:stream";
import type { ApprovalRequest } from "../../core/types.ts";
import { InputEditor } from "./input.ts";
import {
  buildFrame,
  type StatusState,
  Transcript,
} from "./model.ts";
import { Screen } from "./screen.ts";
import { ApprovalDialog } from "./app/approval.ts";
import { handleIdleInput } from "./app/idleInput.ts";
import { normalizePrompt, pageStep } from "./app/prompt.ts";
import { Spinner } from "./app/spinner.ts";
import { writeTranscript } from "./app/transcriptOutput.ts";
import type { ApprovalDecision, TuiAppOptions } from "./app/types/index.ts";

export type { ApprovalDecision, HandleIdleInput, TuiAppOptions } from "./app/types/index.ts";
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
  private readonly spinner = new Spinner();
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
  private readonly approvalDialog = new ApprovalDialog();
  private abortHandler: (() => void) | null = null;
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
    this.approvalDialog.cancel();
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
      spinner: label ? this.spinner.frame : undefined,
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
    this.inputPrompt = normalizePrompt(prompt, this.screen.cols);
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
    return this.approvalDialog.request(request, () => this.renderNow());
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
      modal: this.approvalDialog.modal ?? undefined,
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

  private startSpinner(): void {
    this.spinner.start((frame) => {
      this.status = { ...this.status, spinner: frame };
      this.renderNow();
    });
  }

  private stopSpinner(): void {
    this.spinner.stop();
  }

  private handleKey(token: Parameters<InputEditor["handle"]>[0]): void {
    if (this.approvalDialog.isOpen) {
      this.approvalDialog.handleKey(token, () => this.abortHandler?.(), () => this.renderNow());
      return;
    }
    if (this.inputResolve) {
      this.handleInputKey(token);
      return;
    }
    this.handleBusyKey(token);
  }

  private handleBusyKey(token: Parameters<InputEditor["handle"]>[0]): void {
    handleIdleInput({
      token,
      pageDistance: pageStep(this.screen.rows),
      scroll: (delta) => this.scrollBy(delta),
      interrupt: () => this.abortHandler?.(),
    });
  }

  private handleInputKey(token: Parameters<InputEditor["handle"]>[0]): void {
    if (!this.editor) return;
    if (token.type === "pageUp") {
      if (this.scrollInput(1, Math.max(1, this.inputHeight - 1))) return;
      this.scrollBy(pageStep(this.screen.rows));
      return;
    }
    if (token.type === "pageDown") {
      if (this.scrollInput(-1, Math.max(1, this.inputHeight - 1))) return;
      this.scrollBy(-pageStep(this.screen.rows));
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
    writeTranscript(this.stdout, this.transcript.lines, this.transcript.getPartial() ?? undefined, this.screen.useColor);
  }
}
