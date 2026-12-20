import path from "node:path";
import fs from "node:fs";
import { HARNESS_ERROR_CODE, HarnessError, WorkspaceBoundaryError } from "./errors.ts";

/**
 * Resolves a target path relative to `repoRoot` and rejects currently visible escapes.
 *
 * This is not race-safe against a process that can replace workspace entries between this
 * check and the caller's filesystem operation. Node's path-based fs APIs do not expose the
 * descriptor-relative openat2 boundary needed to make that check atomic; callers must not
 * treat this helper as a sandbox against a concurrently hostile workspace writer.
 */
export function resolveWorkspacePath(repoRoot: string, targetPath: string): string {
  if (repoRoot.includes("\0") || targetPath.includes("\0")) {
    throw new HarnessError(HARNESS_ERROR_CODE.INVALID_TOOL_ARGS, "Workspace paths must not contain NUL characters.");
  }
  const lexicalRoot = path.resolve(repoRoot);
  const normalizedRoot = resolveExistingPrefix(lexicalRoot);
  const resolved = path.isAbsolute(targetPath)
    ? path.resolve(targetPath)
    : path.resolve(lexicalRoot, targetPath);

  const lexicalRelative = path.relative(lexicalRoot, resolved);
  const escapesRoot = !isPathInside(lexicalRoot, resolved);

  if (escapesRoot) {
    throw new WorkspaceBoundaryError(targetPath, normalizedRoot);
  }

  let physicalPath = normalizedRoot;
  const segments = lexicalRelative.split(path.sep).filter(Boolean);
  for (let index = 0; index < segments.length; index += 1) {
    physicalPath = path.join(physicalPath, segments[index]!);
    let entry: fs.Stats;
    try {
      entry = fs.lstatSync(physicalPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      physicalPath = path.join(physicalPath, ...segments.slice(index + 1));
      break;
    }
    if (entry.isSymbolicLink()) {
      try {
        physicalPath = fs.realpathSync(physicalPath);
      } catch {
        throw new WorkspaceBoundaryError(targetPath, normalizedRoot);
      }
    }

    if (!isPathInside(normalizedRoot, physicalPath)) {
      throw new WorkspaceBoundaryError(targetPath, normalizedRoot);
    }
  }

  if (!isPathInside(normalizedRoot, physicalPath)) {
    throw new WorkspaceBoundaryError(targetPath, normalizedRoot);
  }
  return physicalPath;
}

function isPathInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function resolveExistingPrefix(targetPath: string): string {
  let currentPath = targetPath;
  const missingSegments: string[] = [];
  while (true) {
    try {
      return path.join(fs.realpathSync(currentPath), ...missingSegments.reverse());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const parentPath = path.dirname(currentPath);
      if (parentPath === currentPath) throw error;
      missingSegments.push(path.basename(currentPath));
      currentPath = parentPath;
    }
  }
}

export function isInsideWorkspace(repoRoot: string, targetPath: string): boolean {
  try {
    resolveWorkspacePath(repoRoot, targetPath);
    return true;
  } catch {
    return false;
  }
}
