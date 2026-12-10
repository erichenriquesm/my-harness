import fs from "node:fs/promises";
import path from "node:path";
import { SessionExportError, type ExportFileInput, type ExportFileResult } from "./types/export.ts";

export async function writeSessionMarkdown(input: ExportFileInput): Promise<ExportFileResult> {
  const absolutePath = resolveExportPath(input.repoRoot, input.path);
  let handle: Awaited<ReturnType<typeof fs.open>>;
  try {
    handle = await fs.open(absolutePath, "wx", 0o600);
  } catch (error) {
    throw mapOpenError(error, absolutePath);
  }

  try {
    await handle.writeFile(input.markdown, "utf8");
    return { absolutePath };
  } catch (error) {
    const removed = await removePartialFile(handle, absolutePath);
    const detail = removed ? "" : " The partial file could not be removed; delete it manually.";
    throw new SessionExportError("DESTINATION_UNAVAILABLE", `Could not write export file: ${absolutePath}.${detail}`, { cause: error });
  } finally {
    await handle.close();
  }
}

function resolveExportPath(repoRoot: string, requestedPath: string): string {
  const trimmed = requestedPath.trim();
  if (!trimmed || path.extname(trimmed).toLowerCase() !== ".md") {
    throw new SessionExportError("INVALID_PATH", "Export path must be a non-empty .md file path.");
  }
  return path.resolve(repoRoot, trimmed);
}

function mapOpenError(error: unknown, absolutePath: string): SessionExportError {
  if (isNodeError(error) && error.code === "EEXIST") {
    return new SessionExportError("DESTINATION_EXISTS", `Export destination already exists: ${absolutePath}`, { cause: error });
  }
  if (isNodeError(error) && error.code === "ENOENT") {
    return new SessionExportError("DESTINATION_UNAVAILABLE", `Export directory does not exist: ${path.dirname(absolutePath)}`, { cause: error });
  }
  if (isNodeError(error) && (error.code === "EACCES" || error.code === "EPERM")) {
    return new SessionExportError("DESTINATION_UNAVAILABLE", `Permission denied for export destination: ${absolutePath}`, { cause: error });
  }
  return new SessionExportError("DESTINATION_UNAVAILABLE", `Export destination is unavailable: ${absolutePath}`, { cause: error });
}

async function removePartialFile(handle: Awaited<ReturnType<typeof fs.open>>, absolutePath: string): Promise<boolean> {
  try {
    await handle.close();
    await fs.rm(absolutePath);
    return true;
  } catch {
    return false;
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
