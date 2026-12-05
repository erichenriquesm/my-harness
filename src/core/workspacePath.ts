import path from "node:path";
import { WorkspaceBoundaryError } from "./errors.ts";

/**
 * Resolves a target path relative to `repoRoot` and ensures it stays within `repoRoot`.
 */
export function resolveWorkspacePath(repoRoot: string, targetPath: string): string {
  const normalizedRoot = path.resolve(repoRoot);
  const resolved = path.isAbsolute(targetPath)
    ? path.resolve(targetPath)
    : path.resolve(normalizedRoot, targetPath);

  const relative = path.relative(normalizedRoot, resolved);
  const escapesRoot = relative.startsWith("..") || path.isAbsolute(relative);

  if (escapesRoot) {
    throw new WorkspaceBoundaryError(targetPath, normalizedRoot);
  }

  return resolved;
}

export function isInsideWorkspace(repoRoot: string, targetPath: string): boolean {
  try {
    resolveWorkspacePath(repoRoot, targetPath);
    return true;
  } catch {
    return false;
  }
}
