import fs from "node:fs/promises";
import path from "node:path";
import type { ToolDefinition, ToolExecutionContext, ToolResult } from "../core/types.ts";
import type { ToolExecutor } from "../runtime/contracts.ts";
import { createSimpleUnifiedDiff, resolveSafePath } from "./fsHelpers.ts";

interface Hunk {
  readonly oldStart: number;
  readonly lines: readonly string[];
}

function parseUnifiedHunks(patchText: string): Hunk[] {
  const rawLines = patchText.split(/\r?\n/);
  const hunks: Hunk[] = [];
  let currentStart: number | null = null;
  let currentLines: string[] = [];

  for (const line of rawLines) {
    const headerMatch = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(line);
    if (headerMatch) {
      if (currentStart !== null) {
        hunks.push({ oldStart: currentStart, lines: currentLines });
      }
      currentStart = Number.parseInt(headerMatch[1] ?? "1", 10);
      currentLines = [];
      continue;
    }

    if (currentStart === null) continue;
    if (line.startsWith(" ") || line.startsWith("-") || line.startsWith("+")) {
      currentLines.push(line);
    }
  }

  if (currentStart !== null) {
    hunks.push({ oldStart: currentStart, lines: currentLines });
  }

  return hunks;
}

export class ApplyPatchTool implements ToolExecutor {
  readonly definition: ToolDefinition = {
    name: "applyPatch",
    description: "Applies a unified diff patch (@@ hunks) to an existing workspace file.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path relative to workspace root." },
        patch: { type: "string", description: "Unified diff hunks starting with @@ -old,len +new,len @@." },
      },
      required: ["path", "patch"],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const rawPath = typeof args.path === "string" ? args.path : "";
    const patch = typeof args.patch === "string" ? args.patch : "";

    if (rawPath.length === 0 || patch.length === 0) {
      return { toolCallId: "", toolName: "applyPatch", ok: false, output: "Missing required parameters: path and patch" };
    }

    const hunks = parseUnifiedHunks(patch);
    if (hunks.length === 0) {
      return { toolCallId: "", toolName: "applyPatch", ok: false, output: "No valid @@ hunks found in patch." };
    }

    const fullPath = resolveSafePath(context.repoRoot, rawPath);
    const original = await fs.readFile(fullPath, "utf8");
    const lines = original.split("\n");
    let offset = 0;

    for (const hunk of hunks) {
      let cursor = Math.max(0, hunk.oldStart - 1 + offset);
      const replacementLines: string[] = [];
      let consumedOldLines = 0;

      for (const hunkLine of hunk.lines) {
        const prefix = hunkLine[0];
        const text = hunkLine.slice(1);
        if (prefix === " ") {
          if (lines[cursor + consumedOldLines] !== text) {
            return {
              toolCallId: "",
              toolName: "applyPatch",
              ok: false,
              output: `Patch context mismatch at line ${cursor + consumedOldLines + 1} in "${rawPath}".`,
            };
          }
          replacementLines.push(text);
          consumedOldLines += 1;
          continue;
        }
        if (prefix === "-") {
          if (lines[cursor + consumedOldLines] !== text) {
            return {
              toolCallId: "",
              toolName: "applyPatch",
              ok: false,
              output: `Patch removal mismatch at line ${cursor + consumedOldLines + 1} in "${rawPath}".`,
            };
          }
          consumedOldLines += 1;
          continue;
        }
        if (prefix === "+") {
          replacementLines.push(text);
        }
      }

      lines.splice(cursor, consumedOldLines, ...replacementLines);
      offset += replacementLines.length - consumedOldLines;
    }

    const updated = lines.join("\n");
    await fs.writeFile(fullPath, updated, "utf8");
    const rel = path.relative(context.repoRoot, fullPath);

    return {
      toolCallId: "",
      toolName: "applyPatch",
      ok: true,
      output: `Applied ${hunks.length} hunk(s) to ${rel}`,
      diff: createSimpleUnifiedDiff(rel, original, updated),
    };
  }
}
