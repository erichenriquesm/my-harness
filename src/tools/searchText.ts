import fs from "node:fs/promises";
import path from "node:path";
import type { ToolDefinition, ToolExecutionContext, ToolResult } from "../core/types.ts";
import type { ToolExecutor } from "../runtime/contracts.ts";
import { isIgnoredRelativePath, loadIgnoredPatterns, resolveSafePath } from "./fsHelpers.ts";

const MAX_MATCHES = 100;

export class SearchTextTool implements ToolExecutor {
  readonly definition: ToolDefinition = {
    name: "searchText",
    description: "Searches for a regex or literal text pattern across workspace files, respecting .gitignore.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Text or regular expression to search." },
        path: { type: "string", description: "Optional directory or file path relative to workspace root." },
        isRegex: { type: "boolean", description: "Treat query as regex (default false)." },
      },
      required: ["query"],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const query = typeof args.query === "string" ? args.query : "";
    if (query.length === 0) {
      return { toolCallId: "", toolName: "searchText", ok: false, output: "Missing required parameter: query" };
    }

    const rawPath = typeof args.path === "string" && args.path.length > 0 ? args.path : ".";
    const searchRoot = resolveSafePath(context.repoRoot, rawPath);
    const isRegex = args.isRegex === true;
    const matcher = isRegex ? new RegExp(query) : null;
    const ignorePatterns = await loadIgnoredPatterns(context.repoRoot);

    const matches: string[] = [];
    const glob = new Bun.Glob("**/*");

    const stat = await fs.stat(searchRoot);
    if (stat.isFile()) {
      await this.scanFile(searchRoot, context.repoRoot, query, matcher, matches);
      return {
        toolCallId: "",
        toolName: "searchText",
        ok: true,
        output: matches.length > 0 ? matches.join("\n") : "No matches found.",
      };
    }

    for await (const relFile of glob.scan({ cwd: searchRoot, onlyFiles: true, dot: true })) {
      const fullFile = path.join(searchRoot, relFile);
      const relToRepo = path.relative(context.repoRoot, fullFile);
      if (isIgnoredRelativePath(relToRepo, ignorePatterns)) continue;
      await this.scanFile(fullFile, context.repoRoot, query, matcher, matches);
      if (matches.length >= MAX_MATCHES) break;
    }

    return {
      toolCallId: "",
      toolName: "searchText",
      ok: true,
      output: matches.length > 0 ? matches.join("\n") : "No matches found.",
    };
  }

  private async scanFile(
    fullPath: string,
    repoRoot: string,
    query: string,
    matcher: RegExp | null,
    matches: string[],
  ): Promise<void> {
    try {
      const content = await fs.readFile(fullPath, "utf8");
      if (content.includes("\0")) return;
      const rel = path.relative(repoRoot, fullPath);
      const lines = content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? "";
        const hit = matcher ? matcher.test(line) : line.includes(query);
        if (!hit) continue;
        matches.push(`${rel}:${i + 1}: ${line.trim()}`);
        if (matches.length >= MAX_MATCHES) return;
      }
    } catch {
      // Skip unreadable/binary files.
    }
  }
}
