import type { ToolDefinition, ToolExecutionContext, ToolResult } from "../core/types.ts";
import type { ToolExecutor } from "../runtime/contracts.ts";
import { accessWorkspaceFile } from "./workspaceFileAccess.ts";

export class ReadFileTool implements ToolExecutor {
  readonly definition: ToolDefinition = {
    name: "readFile",
    description: "Reads a file within the workspace, optionally limited to a 1-based line range.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path relative to workspace root." },
        startLine: { type: "integer", description: "Optional 1-based start line." },
        endLine: { type: "integer", description: "Optional 1-based inclusive end line." },
      },
      required: ["path"],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const rawPath = typeof args.path === "string" ? args.path : "";
    if (rawPath.length === 0) {
      return { toolCallId: "", toolName: "readFile", ok: false, output: "Missing required parameter: path" };
    }

    const startLine = typeof args.startLine === "number" && args.startLine >= 1 ? Math.floor(args.startLine) : 1;
    const endLine = typeof args.endLine === "number" && args.endLine >= startLine ? Math.floor(args.endLine) : Infinity;
    return accessWorkspaceFile({ kind: "read", repoRoot: context.repoRoot, targetPath: rawPath, startLine, endLine });
  }
}
