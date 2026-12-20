import type { HarnessErrorCode } from "../../core/errors.ts";
import type { ToolResult } from "../../core/types.ts";

export interface WorkspaceFilePath {
  readonly repoRoot: string;
  readonly targetPath: string;
}

export interface WorkspaceFileRead extends WorkspaceFilePath {
  readonly kind: "read";
  readonly startLine: number;
  readonly endLine: number;
}

export interface WorkspaceFileWrite extends WorkspaceFilePath {
  readonly kind: "write";
  readonly content: string;
  readonly overwrite: boolean;
}

export type WorkspaceFileRequest = WorkspaceFileRead | WorkspaceFileWrite;

export type WorkspaceFileReply =
  | { readonly ok: true; readonly result: ToolResult }
  | { readonly ok: false; readonly message: string; readonly code?: HarnessErrorCode };

export interface RelativeWorkspaceFs {
  open(parent: number, name: Buffer, flags: number, mode: number): number;
  mkdir(parent: number, name: Buffer, mode: number): number;
  errno(): number;
  close(): void;
}
