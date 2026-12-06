import readline from "node:readline/promises";
import type { ApprovalRequest } from "../core/types.ts";
import type { ApprovalPrompter } from "../runtime/contracts.ts";

export interface TerminalApprovalOptions {
  readonly nonInteractive?: boolean;
  readonly stdin?: NodeJS.ReadableStream;
  readonly stdout?: NodeJS.WritableStream;
}

export class TerminalApprovalPrompter implements ApprovalPrompter {
  private readonly nonInteractive: boolean;
  private readonly stdin: NodeJS.ReadableStream;
  private readonly stdout: NodeJS.WritableStream;

  constructor(options: TerminalApprovalOptions = {}) {
    const isTty = Boolean((options.stdin as { isTTY?: boolean } | undefined)?.isTTY ?? process.stdin.isTTY);
    this.nonInteractive = options.nonInteractive === true || !isTty;
    this.stdin = options.stdin ?? process.stdin;
    this.stdout = options.stdout ?? process.stdout;
  }

  async requestApproval(request: ApprovalRequest): Promise<"approve" | "approve_session" | "deny"> {
    const source = request.agentLabel ? `${request.agentLabel} → ${request.toolName}` : request.toolName;

    if (this.nonInteractive) {
      this.stdout.write(
        `\n[blocked] ${source}: ${request.commandPreview} (${request.reason}) — non-interactive mode.\n` +
          "  Tip: use --permission-mode autonomous (or /mode in REPL) to adjust permission level.\n",
      );
      return "deny";
    }

    this.stdout.write(`\n[approval required] ${source}\n`);
    this.stdout.write(`  Reason:  ${request.reason}\n`);
    this.stdout.write(`  Command: ${request.commandPreview}\n`);
    this.stdout.write("  Tip: use /mode (ask | auto-edit | autonomous) to switch permission level.\n");

    const rl = readline.createInterface({
      input: this.stdin,
      output: this.stdout,
    });

    try {
      const answer = (
        await rl.question("  Allow execution? ([y]es / [a]lways this session / [N]o): ")
      )
        .trim()
        .toLowerCase();

      if (answer === "a" || answer === "always" || answer === "sempre") {
        return "approve_session";
      }
      if (answer === "y" || answer === "yes" || answer === "s" || answer === "sim") {
        return "approve";
      }
      return "deny";
    } finally {
      rl.close();
    }
  }
}
