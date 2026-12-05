import fs from "node:fs/promises";
import path from "node:path";
import type { ToolDefinition, ToolExecutionContext, ToolResult } from "../core/types.ts";
import type { ToolExecutor } from "../runtime/contracts.ts";
import { createSimpleUnifiedDiff, resolveSafePath } from "./fsHelpers.ts";

export class WriteFileTool implements ToolExecutor {
  readonly definition: ToolDefinition = {
    name: "writeFile",
    description: "Creates a new file or overwrites an existing file within the workspace.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path relative to workspace root." },
        content: { type: "string", description: "Full file contents to write." },
        overwrite: { type: "boolean", description: "Must be true to overwrite an existing file (default false)." },
      },
      required: ["path", "content"],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const rawPath = typeof args.path === "string" ? args.path : "";
    const content = typeof args.content === "string" ? args.content : undefined;
    const overwrite = args.overwrite === true;

    if (rawPath.length === 0 || content === undefined) {
      return { toolCallId: "", toolName: "writeFile", ok: false, output: "Missing required parameters: path and content" };
    }

    const fullPath = resolveSafePath(context.repoRoot, rawPath);
    let previousContent = "";
    let exists = false;

    try {
      previousContent = await fs.readFile(fullPath, "utf8");
      exists = true;
    } catch {
      exists = false;
    }

    if (exists && !overwrite) {
      return {
        toolCallId: "",
        toolName: "writeFile",
        ok: false,
        output: `File "${rawPath}" already exists. Pass overwrite: true or use editFile.`,
      };
    }

    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content, "utf8");
    const rel = path.relative(context.repoRoot, fullPath);

    return {
      toolCallId: "",
      toolName: "writeFile",
      ok: true,
      output: `${exists ? "Overwrote" : "Created"} ${rel}`,
      diff: createSimpleUnifiedDiff(rel, previousContent, content),
    };
  }
}
