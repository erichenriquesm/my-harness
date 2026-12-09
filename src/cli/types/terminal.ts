export interface TerminalRendererOptions {
  readonly stdout?: NodeJS.WriteStream;
  readonly stderr?: NodeJS.WriteStream;
  readonly noColor?: boolean;
  readonly isTTY?: boolean;
}

export interface TerminalApprovalOptions {
  readonly nonInteractive?: boolean;
  readonly noColor?: boolean;
  readonly stdin?: NodeJS.ReadableStream;
  readonly stdout?: NodeJS.WritableStream;
}
