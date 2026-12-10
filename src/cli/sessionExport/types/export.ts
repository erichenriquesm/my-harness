export type ExportErrorCode =
  | "INVALID_PATH"
  | "DESTINATION_EXISTS"
  | "DESTINATION_UNAVAILABLE";

export class SessionExportError extends Error {
  constructor(
    readonly code: ExportErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "SessionExportError";
  }
}

export interface ExportFileInput {
  readonly repoRoot: string;
  readonly path: string;
  readonly markdown: string;
}

export interface ExportFileResult {
  readonly absolutePath: string;
}
