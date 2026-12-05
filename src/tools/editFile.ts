import fs from "node:fs/promises";
import path from "node:path";
import type { ToolDefinition, ToolExecutionContext, ToolResult } from "../core/types.ts";
import type { ToolExecutor } from "../runtime/contracts.ts";
import { createSimpleUnifiedDiff, resolveSafePath } from "./fsHelpers.ts";

export class EditFileTool implements ToolExecutor {
  readonly definition: ToolDefinition = {
    name: "editFile",
    description: "Replaces an exact target text block inside an existing workspace file.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path relative to workspace root." },
        target: { type: "string", description: "Exact existing text to replace." },
        replacement: { type: "string", description: "Replacement text." },
        replaceAll: { type: "boolean", description: "Replace all occurrences (default false)." },
      },
      required: ["path", "target", "replacement"],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const rawPath = typeof args.path === "string" ? args.path : "";
    const target = typeof args.target === "string" ? args.target : "";
    const replacement = typeof args.replacement === "string" ? args.replacement : undefined;
    const replaceAll = args.replaceAll === true;

    if (rawPath.length === 0 || target.length === 0 || replacement === undefined) {
      return { toolCallId: "", toolName: "editFile", ok: false, output: "Missing required parameters: path, target, replacement" };
    }

    const fullPath = resolveSafePath(context.repoRoot, rawPath);
    const original = await fs.readFile(fullPath, "utf8");
    const occurrences = original.split(target).length - 1;

    if (occurrences === 0) {
      return {
        toolCallId: "",
        toolName: "editFile",
        ok: false,
        output: `Target text not found in "${rawPath}". Read the file again before editing.`,
      };
    }

    if (occurrences > 1 && !replaceAll) {
      return {
        toolCallId: "",
        toolName: "editFile",
        ok: false,
        output: `Target text matched ${occurrences} times in "${rawPath}". Provide more surrounding context or set replaceAll: true.`,
      };
    }

    const updated = replaceAll
      ? original.split(target).join(replacement)
      : original.replace(target, replacement);

    await fs.writeFile(fullPath, updated, "utf8");
    const rel = path.relative(context.repoRoot, fullPath);

    return {
      toolCallId: "",
      toolName: "editFile",
      ok: true,
      output: `Updated ${rel} (${replaceAll ? occurrences : 1} replacement)`,
      diff: createSimpleUnifiedDiff(rel, original, updated),
    };
  }
}
