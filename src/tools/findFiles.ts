import path from "node:path";
import type { ToolDefinition, ToolExecutionContext, ToolResult } from "../core/types.ts";
import type { ToolExecutor } from "../runtime/contracts.ts";
import { isIgnoredRelativePath, loadIgnoredPatterns, resolveSafePath } from "./fsHelpers.ts";

const MAX_RESULTS = 200;

export class FindFilesTool implements ToolExecutor {
  readonly definition: ToolDefinition = {
    name: "findFiles",
    description: "Finds files matching a glob pattern within the workspace, respecting .gitignore.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Glob pattern, e.g. '**/*.ts'." },
        path: { type: "string", description: "Optional base directory relative to workspace root." },
      },
      required: ["pattern"],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const pattern = typeof args.pattern === "string" ? args.pattern : "";
    if (pattern.length === 0) {
      return { toolCallId: "", toolName: "findFiles", ok: false, output: "Missing required parameter: pattern" };
    }

    const rawPath = typeof args.path === "string" && args.path.length > 0 ? args.path : ".";
    const searchRoot = resolveSafePath(context.repoRoot, rawPath);
    const ignorePatterns = await loadIgnoredPatterns(context.repoRoot);

    const glob = new Bun.Glob(pattern);
    const found: string[] = [];

    for await (const relFile of glob.scan({ cwd: searchRoot, onlyFiles: true, dot: true })) {
      const relToRepo = path.relative(context.repoRoot, path.join(searchRoot, relFile));
      if (isIgnoredRelativePath(relToRepo, ignorePatterns)) continue;
      found.push(relToRepo);
      if (found.length >= MAX_RESULTS) break;
    }

    found.sort();
    return {
      toolCallId: "",
      toolName: "findFiles",
      ok: true,
      output: found.length > 0 ? found.join("\n") : "No files matched.",
    };
  }
}
