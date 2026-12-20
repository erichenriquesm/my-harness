import { Worker } from "node:worker_threads";
import { HARNESS_ERROR_CODE, HarnessError, WorkspaceBoundaryError } from "../core/errors.ts";
import type { ToolResult } from "../core/types.ts";
import type { WorkspaceFileReply, WorkspaceFileRequest } from "./types/workspaceFileAccess.ts";

export function accessWorkspaceFile(request: WorkspaceFileRequest): Promise<ToolResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./workspaceFileAccessWorker.ts", import.meta.url), { workerData: request });
    worker.once("message", (reply: WorkspaceFileReply) => {
      if (reply.ok) return resolve(reply.result);
      if (reply.code === HARNESS_ERROR_CODE.WORKSPACE_BOUNDARY) {
        const error = new WorkspaceBoundaryError(request.targetPath, request.repoRoot);
        error.message = reply.message;
        return reject(error);
      }
      reject(reply.code ? new HarnessError(reply.code, reply.message) : new Error(reply.message));
    });
    worker.once("error", reject);
    worker.once("exit", (code) => reject(new Error(`Workspace file worker exited before responding (${code}).`)));
  });
}
