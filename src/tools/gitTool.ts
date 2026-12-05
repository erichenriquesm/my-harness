import type { ToolDefinition, ToolExecutionContext, ToolResult } from "../core/types.ts";
import type { ToolExecutor } from "../runtime/contracts.ts";

const ALLOWED_ACTIONS = new Set([
  "status",
  "diff",
  "log",
  "branch",
  "add",
  "commit",
  "push",
  "reset",
  "clean",
  "rebase",
]);

export class GitTool implements ToolExecutor {
  readonly definition: ToolDefinition = {
    name: "gitTool",
    description: "Executes Git operations (status, diff, log, branch, add, commit, etc.) in the workspace.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["status", "diff", "log", "branch", "add", "commit", "push", "reset", "clean", "rebase"],
        },
        args: {
          type: "array",
          items: { type: "string" },
          description: "Optional arguments passed to the git subcommand.",
        },
      },
      required: ["action"],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const action = typeof args.action === "string" ? args.action : "";
    if (!ALLOWED_ACTIONS.has(action)) {
      return { toolCallId: "", toolName: "gitTool", ok: false, output: `Unsupported git action: ${action}` };
    }

    const extraArgs = Array.isArray(args.args)
      ? args.args.filter((item): item is string => typeof item === "string")
      : [];

    const cmdArgs = action === "log" && extraArgs.length === 0
      ? ["log", "-n", "10", "--oneline"]
      : [action, ...extraArgs];

    const proc = Bun.spawn(["git", ...cmdArgs], {
      cwd: context.repoRoot,
      stdout: "pipe",
      stderr: "pipe",
    });

    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);

    const combined = [stdout.trimEnd(), stderr.trimEnd()].filter((s) => s.length > 0).join("\n");
    return {
      toolCallId: "",
      toolName: "gitTool",
      ok: exitCode === 0,
      output: combined.length > 0 ? combined : `(git ${action} exited with ${exitCode})`,
    };
  }
}
