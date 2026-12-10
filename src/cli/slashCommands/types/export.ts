export interface ExportArguments {
  readonly path: string;
  readonly sessionId?: string;
}

export type ParseExportResult =
  | { readonly ok: true; readonly value: ExportArguments }
  | { readonly ok: false; readonly message: string };
