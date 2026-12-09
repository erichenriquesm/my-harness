export interface StyledLine {
  readonly text: string;
  readonly style?: string;
}

export interface Suggestion {
  readonly usage: string;
  readonly description: string;
}

export interface StatusState {
  readonly model: string;
  readonly reasoning: string;
  readonly permissionMode: string;
  readonly lastPromptTokens: number;
  readonly totalTokens: number;
  readonly contextWindowTokens: number;
  readonly sessionId?: string;
  readonly gitBranch?: string;
  readonly busy?: string;
  readonly spinner?: string;
}

export interface ApprovalModal {
  readonly title: string;
  readonly lines: readonly string[];
  readonly hint: string;
}

export interface FrameInput {
  readonly rows: number;
  readonly cols: number;
  readonly useColor: boolean;
  readonly transcript: readonly StyledLine[];
  readonly partial?: StyledLine;
  readonly status: StatusState;
  readonly inputBuffer: string;
  readonly inputCursor: number;
  readonly inputPrompt: string;
  readonly inputActive: boolean;
  readonly scrollOffset: number;
  /** Rows the input window is panned up from its auto-follow position. */
  readonly inputScroll?: number;
  readonly suggestions?: readonly Suggestion[];
  readonly modal?: ApprovalModal;
}

export interface Frame {
  readonly lines: readonly string[];
  readonly cursorRow: number;
  readonly cursorCol: number;
  readonly hideCursor: boolean;
  /** Scroll offset actually used after clamping to the visible content. */
  readonly scrollOffset: number;
  /** Rows the input window is actually panned up (after clamping). */
  readonly inputScroll: number;
  /** Maximum pan the input window can apply for the current cursor position. */
  readonly inputMaxScroll: number;
  /** Total visual rows the input buffer currently needs. */
  readonly inputRows: number;
  /** Visual rows available for the input block. */
  readonly inputHeight: number;
}

export interface InputLayout {
  readonly rows: readonly string[];
  readonly cursorRow: number;
  readonly cursorCol: number;
}

export interface InputLayoutRequest {
  readonly buffer: string;
  readonly cursor: number;
  readonly prompt: string;
  readonly columns: number;
}
