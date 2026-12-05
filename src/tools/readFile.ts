import fs from "node:fs/promises";
import type { ToolDefinition, ToolExecutionContext, ToolResult } from "../core/types.ts";
import type { ToolExecutor } from "../runtime/contracts.ts";
import { resolveSafePath } from "./fsHelpers.ts";

const MAX_LINES = 400;
const MAX_BYTES = 32 * 1024;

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

    const fullPath = resolveSafePath(context.repoRoot, rawPath);
    const content = await fs.readFile(fullPath, "utf8");
    const lines = content.split("\n");

    const start = typeof args.startLine === "number" && args.startLine >= 1 ? Math.floor(args.startLine) : 1;
    const requestedEnd =
      typeof args.endLine === "number" && args.endLine >= start ? Math.floor(args.endLine) : lines.length;
    const cappedEnd = Math.min(requestedEnd, start + MAX_LINES - 1, lines.length);

    const formatted: string[] = [];
    let byteCount = 0;
    let truncated = cappedEnd < requestedEnd && cappedEnd < lines.length;

    for (let i = start - 1; i < cappedEnd; i++) {
      const lineText = `${i + 1}: ${lines[i] ?? ""}`;
      if (byteCount + lineText.length > MAX_BYTES) {
        truncated = true;
        break;
      }
      formatted.push(lineText);
      byteCount += lineText.length + 1;
    }

    if (truncated) {
      formatted.push(`... [truncated; total lines: ${lines.length}. Pass startLine/endLine to read more.]`);
    }

    return {
      toolCallId: "",
      toolName: "readFile",
      ok: true,
      output: formatted.join("\n"),
    };
  }
}
