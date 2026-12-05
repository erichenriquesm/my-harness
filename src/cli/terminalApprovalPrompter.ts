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

  async requestApproval(request: ApprovalRequest): Promise<"approve" | "deny"> {
    if (this.nonInteractive) {
      this.stdout.write(
        `\n[blocked] ${request.toolName}: ${request.commandPreview} (${request.reason}) — non-interactive mode.\n`,
      );
      return "deny";
    }

    this.stdout.write(`\n[approval required] ${request.toolName}\n`);
    this.stdout.write(`  Reason:  ${request.reason}\n`);
    this.stdout.write(`  Command: ${request.commandPreview}\n`);

    const rl = readline.createInterface({
      input: this.stdin,
      output: this.stdout,
    });

    try {
      const answer = (await rl.question("  Allow execution? (y/N): ")).trim().toLowerCase();
      return answer === "y" || answer === "yes" || answer === "s" || answer === "sim"
        ? "approve"
        : "deny";
    } finally {
      rl.close();
    }
  }
}
