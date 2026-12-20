import type { ToolDefinition, ToolExecutionContext, ToolResult } from "../core/types.ts";
import type { ToolExecutor } from "../runtime/contracts.ts";
import { accessWorkspaceFile } from "./workspaceFileAccess.ts";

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

    return accessWorkspaceFile({ kind: "write", repoRoot: context.repoRoot, targetPath: rawPath, content, overwrite });
  }
}
