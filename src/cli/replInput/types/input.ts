export type KeyToken =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "newline" }
  | { readonly type: "submit" }
  | { readonly type: "backspace" }
  | { readonly type: "delete" }
  | { readonly type: "left" }
  | { readonly type: "right" }
  | { readonly type: "up" }
  | { readonly type: "down" }
  | { readonly type: "home" }
  | { readonly type: "end" }
  | { readonly type: "tab" }
  | { readonly type: "pageUp" }
  | { readonly type: "pageDown" }
  | { readonly type: "scrollUp" }
  | { readonly type: "scrollDown" }
  | { readonly type: "clearLine" }
  | { readonly type: "killToEnd" }
  | { readonly type: "deleteWord" }
  | { readonly type: "sigint" }
  | { readonly type: "eof" };

export interface ParsedEscapeSequence {
  readonly tokens: readonly KeyToken[];
  readonly nextIndex: number;
}

export interface LineBounds {
  readonly start: number;
  readonly end: number;
}

export interface VisualCursorLayout {
  readonly cursorRow: number;
  readonly cursorCol: number;
  readonly endRow: number;
}

export interface VisualLayoutInput {
  readonly buffer: string;
  readonly cursor: number;
  readonly promptWidth: number;
  readonly continuationWidth: number;
  readonly columns: number;
}

export interface ReadPromptInputOptions {
  readonly promptPrefix: string;
  readonly stdin?: NodeJS.ReadStream;
  readonly stdout?: NodeJS.WriteStream;
  readonly history?: readonly string[];
  readonly useColor?: boolean;
}

export interface PromptRenderInput {
  readonly buffer: string;
  readonly cursor: number;
  readonly promptPrefix: string;
  readonly promptWidth: number;
  readonly continuationPrefix: string;
  readonly continuationWidth: number;
  readonly stdout: NodeJS.WriteStream;
  readonly useColor: boolean;
  readonly showSuggestions: boolean;
  readonly previousCursorRow: number;
}
