import fs from "node:fs/promises";
import path from "node:path";
import { resolveWorkspacePath } from "../core/workspacePath.ts";

const DEFAULT_IGNORED = new Set([".git", "node_modules", ".DS_Store"]);

export async function loadIgnoredPatterns(repoRoot: string): Promise<readonly string[]> {
  try {
    const raw = await fs.readFile(resolveWorkspacePath(repoRoot, ".gitignore"), "utf8");
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#") && !line.startsWith("!"));
  } catch {
    return [];
  }
}

export function isIgnoredRelativePath(relativePath: string, patterns: readonly string[]): boolean {
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\.\//, "");
  const segments = normalized.split("/");
  if (segments.some((seg) => DEFAULT_IGNORED.has(seg))) {
    return true;
  }

  for (const rawPattern of patterns) {
    const pattern = rawPattern.replace(/\/$/, "");
    if (pattern.length === 0) continue;
    if (normalized === pattern || normalized.startsWith(`${pattern}/`) || segments.includes(pattern)) {
      return true;
    }
    if (pattern.startsWith("*") && normalized.endsWith(pattern.slice(1))) {
      return true;
    }
  }

  return false;
}

export function resolveSafePath(repoRoot: string, rawPath: string): string {
  return resolveWorkspacePath(repoRoot, rawPath);
}

export function createSimpleUnifiedDiff(relativePath: string, before: string, after: string): string {
  const beforeLines = before.length === 0 ? [] : before.split("\n");
  const afterLines = after.length === 0 ? [] : after.split("\n");

  let prefix = 0;
  while (
    prefix < beforeLines.length &&
    prefix < afterLines.length &&
    beforeLines[prefix] === afterLines[prefix]
  ) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < beforeLines.length - prefix &&
    suffix < afterLines.length - prefix &&
    beforeLines[beforeLines.length - 1 - suffix] === afterLines[afterLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const contextStart = Math.max(0, prefix - 2);
  const removedEnd = beforeLines.length - suffix;
  const addedEnd = afterLines.length - suffix;
  const contextAfterEnd = Math.min(beforeLines.length, removedEnd + 2);

  const lines: string[] = [
    `--- a/${relativePath}`,
    `+++ b/${relativePath}`,
    `@@ -${contextStart + 1},${Math.max(0, contextAfterEnd - contextStart)} +${contextStart + 1},${Math.max(0, addedEnd - contextStart + (contextAfterEnd - removedEnd))} @@`,
  ];

  for (let i = contextStart; i < prefix; i++) {
    lines.push(` ${beforeLines[i]}`);
  }
  for (let i = prefix; i < removedEnd; i++) {
    lines.push(`-${beforeLines[i]}`);
  }
  for (let i = prefix; i < addedEnd; i++) {
    lines.push(`+${afterLines[i]}`);
  }
  for (let i = removedEnd; i < contextAfterEnd; i++) {
    lines.push(` ${beforeLines[i]}`);
  }

  return lines.join("\n");
}
