import fs from "node:fs/promises";
import path from "node:path";
import type { ToolDefinition, ToolExecutionContext, ToolResult } from "../core/types.ts";
import type { ToolExecutor } from "../runtime/contracts.ts";
import { isIgnoredRelativePath, loadIgnoredPatterns, resolveSafePath } from "./fsHelpers.ts";

export class ListDirectoryTool implements ToolExecutor {
  readonly definition: ToolDefinition = {
    name: "listDirectory",
    description: "Lists files and subdirectories in a workspace directory, respecting .gitignore.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Directory path relative to workspace root (defaults to '.')." },
      },
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const rawPath = typeof args.path === "string" && args.path.length > 0 ? args.path : ".";
    const fullPath = resolveSafePath(context.repoRoot, rawPath);
    const ignorePatterns = await loadIgnoredPatterns(context.repoRoot);
    const entries = await fs.readdir(fullPath, { withFileTypes: true });

    const lines: string[] = [];
    for (const entry of entries) {
      const rel = path.relative(context.repoRoot, path.join(fullPath, entry.name));
      if (isIgnoredRelativePath(rel, ignorePatterns)) continue;
      lines.push(entry.isDirectory() ? `[dir]  ${entry.name}/` : `[file] ${entry.name}`);
    }

    lines.sort();
    return {
      toolCallId: "",
      toolName: "listDirectory",
      ok: true,
      output: lines.length > 0 ? lines.join("\n") : "(empty directory)",
    };
  }
}
