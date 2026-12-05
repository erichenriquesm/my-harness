import type { ToolDefinition, ToolExecutionContext, ToolResult } from "../core/types.ts";
import type { ToolExecutor } from "../runtime/contracts.ts";

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_OUTPUT_BYTES = 16 * 1024;

function truncateOutput(text: string): string {
  if (Buffer.byteLength(text, "utf8") <= MAX_OUTPUT_BYTES) return text;
  const sliced = Buffer.from(text, "utf8").subarray(0, MAX_OUTPUT_BYTES).toString("utf8");
  return `${sliced}\n... [output truncated at 16 KB]`;
}

export class RunCommandTool implements ToolExecutor {
  private readonly defaultTimeoutMs: number;

  readonly definition: ToolDefinition = {
    name: "runCommand",
    description: "Executes a shell command in the workspace root (tests, lint, build, etc.) with timeout.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        command: { type: "string", description: "Shell command to execute." },
        timeoutMs: { type: "integer", description: "Optional timeout in milliseconds." },
      },
      required: ["command"],
    },
  };

  constructor(defaultTimeoutMs = DEFAULT_TIMEOUT_MS) {
    this.defaultTimeoutMs = defaultTimeoutMs;
  }

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const command = typeof args.command === "string" ? args.command.trim() : "";
    if (command.length === 0) {
      return { toolCallId: "", toolName: "runCommand", ok: false, output: "Missing required parameter: command" };
    }

    const timeoutMs =
      typeof args.timeoutMs === "number" && args.timeoutMs > 0 ? args.timeoutMs : this.defaultTimeoutMs;

    const proc = Bun.spawn(["sh", "-c", command], {
      cwd: context.repoRoot,
      stdout: "pipe",
      stderr: "pipe",
    });

    let timedOut = false;
    let aborted = false;

    const onAbort = () => {
      aborted = true;
      try {
        proc.kill("SIGTERM");
      } catch {
        // Ignore if already exited.
      }
    };

    context.signal?.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        proc.kill("SIGTERM");
      } catch {
        // Ignore if already exited.
      }
    }, timeoutMs);

    try {
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);

      const parts: string[] = [];
      if (timedOut) parts.push(`Command timed out after ${timeoutMs}ms.`);
      if (aborted) parts.push("Command aborted by user.");
      parts.push(`Exit code: ${exitCode}`);
      if (stdout.trim().length > 0) parts.push(`STDOUT:\n${stdout.trimEnd()}`);
      if (stderr.trim().length > 0) parts.push(`STDERR:\n${stderr.trimEnd()}`);

      const output = truncateOutput(parts.join("\n\n"));
      return {
        toolCallId: "",
        toolName: "runCommand",
        ok: !timedOut && !aborted && exitCode === 0,
        output,
      };
    } finally {
      clearTimeout(timer);
      context.signal?.removeEventListener("abort", onAbort);
    }
  }
}
