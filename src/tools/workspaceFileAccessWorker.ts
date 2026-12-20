import fs from "node:fs";
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { HarnessError } from "../core/errors.ts";
import type { ToolResult } from "../core/types.ts";
import { createSimpleUnifiedDiff } from "./fsHelpers.ts";
import { withWorkspaceFile } from "./openWorkspaceFile.ts";
import { readFileExcerpt } from "./readFileExcerpt.ts";
import type { WorkspaceFileRead, WorkspaceFileReply, WorkspaceFileRequest, WorkspaceFileWrite } from "./types/workspaceFileAccess.ts";

const { O_RDONLY, O_WRONLY, O_CREAT, O_EXCL } = fs.constants;

async function execute(request: WorkspaceFileRequest): Promise<WorkspaceFileReply> {
  try {
    const result = request.kind === "read" ? await read(request) : await write(request);
    return { ok: true, result };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof HarnessError ? error.code : undefined,
    };
  }
}

async function read(request: WorkspaceFileRead): Promise<ToolResult> {
  const output = await withWorkspaceFile(request, O_RDONLY, (fd) => readFileExcerpt(fd, request));
  return { toolCallId: "", toolName: "readFile", ok: true, output };
}

async function write(request: WorkspaceFileWrite): Promise<ToolResult> {
  try {
    await withWorkspaceFile(request, O_WRONLY | O_CREAT | O_EXCL, (fd) => fs.writeFileSync(fd, request.content, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    return writeExisting(request);
  }
  return writeResult(request, "", false);
}

async function writeExisting(request: WorkspaceFileWrite): Promise<ToolResult> {
  if (!request.overwrite) {
    return {
      toolCallId: "",
      toolName: "writeFile",
      ok: false,
      output: `File "${request.targetPath}" already exists. Pass overwrite: true or use editFile.`,
    };
  }

  const previous = await readPreviousContent(request);
  await withWorkspaceFile(request, O_WRONLY, (fd) => {
    fs.ftruncateSync(fd, 0);
    fs.writeFileSync(fd, request.content, "utf8");
  });
  return writeResult(request, previous, true);
}

async function readPreviousContent(request: WorkspaceFileWrite): Promise<string> {
  try {
    return await withWorkspaceFile(request, O_RDONLY, (fd) => fs.readFileSync(fd, "utf8"));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EACCES" || code === "EPERM") return "";
    throw error;
  }
}

function writeResult(request: WorkspaceFileWrite, previous: string, existed: boolean): ToolResult {
  const rel = path.relative(request.repoRoot, path.resolve(request.repoRoot, request.targetPath));
  return {
    toolCallId: "",
    toolName: "writeFile",
    ok: true,
    output: `${existed ? "Overwrote" : "Created"} ${rel}`,
    diff: createSimpleUnifiedDiff(rel, previous, request.content),
  };
}

parentPort!.postMessage(await execute(workerData as WorkspaceFileRequest));
