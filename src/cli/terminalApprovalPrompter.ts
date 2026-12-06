import readline from "node:readline/promises";
import type { ApprovalRequest } from "../core/types.ts";
import type { ApprovalPrompter } from "../runtime/contracts.ts";

export interface TerminalApprovalOptions {
  readonly nonInteractive?: boolean;
  readonly noColor?: boolean;
  readonly stdin?: NodeJS.ReadableStream;
  readonly stdout?: NodeJS.WritableStream;
}

export class TerminalApprovalPrompter implements ApprovalPrompter {
  private readonly nonInteractive: boolean;
  private readonly useColor: boolean;
  private readonly stdin: NodeJS.ReadableStream;
  private readonly stdout: NodeJS.WritableStream;

  constructor(options: TerminalApprovalOptions = {}) {
    const isTty = Boolean((options.stdin as { isTTY?: boolean } | undefined)?.isTTY ?? process.stdin.isTTY);
    this.nonInteractive = options.nonInteractive === true || !isTty;
    this.useColor = !(options.noColor ?? Boolean(process.env.NO_COLOR));
    this.stdin = options.stdin ?? process.stdin;
    this.stdout = options.stdout ?? process.stdout;
  }

  private color(code: string, text: string): string {
    return this.useColor ? `\x1b[${code}m${text}\x1b[0m` : text;
  }

  async requestApproval(request: ApprovalRequest): Promise<"approve" | "approve_session" | "deny"> {
    const source = request.agentLabel ? `${request.agentLabel} → ${request.toolName}` : request.toolName;

    if (this.nonInteractive) {
      this.stdout.write(
        `\n${this.color("1;31", `[blocked] ${source}:`)} ${request.commandPreview} ${this.color("90", `(${request.reason}) — non-interactive mode.`)}\n` +
          `  ${this.color("90", "Tip: use --permission-mode autonomous (or /mode in REPL) to adjust permission level.")}\n`,
      );
      return "deny";
    }

    const border = this.color("33", "┌─");
    const bottom = this.color("33", "└────────────────────────────────────────────────────────────");
    const pipe = this.color("33", "│");

    this.stdout.write(`\n${border} ${this.color("1;33", `Approval required · ${source}`)}\n`);
    this.stdout.write(`${pipe} ${this.color("90", "Reason: ")} ${request.reason}\n`);
    this.stdout.write(`${pipe} ${this.color("90", "Command:")} ${this.color("1;37", request.commandPreview)}\n`);
    this.stdout.write(
      `${pipe} ${this.color("90", "Tip: use /mode (ask | auto-edit | autonomous) to switch permission level.")}\n`,
    );
    this.stdout.write(`${bottom}\n`);

    const rl = readline.createInterface({
      input: this.stdin,
      output: this.stdout,
    });

    try {
      const promptText = this.color(
        "1;33",
        "  Allow execution? ([y]es / [a]lways this session / [N]o): ",
      );
      const answer = (await rl.question(promptText)).trim().toLowerCase();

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
