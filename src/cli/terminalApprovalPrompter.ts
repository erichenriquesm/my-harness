import { SGR_DIM, SGR_YELLOW, SGR_BOLD_WHITE, SGR_BOLD_RED, SGR_BOLD_YELLOW, styleText } from "./terminalSequences.ts";
import readline from "node:readline/promises";
import type { ApprovalRequest } from "../core/types.ts";
import type { ApprovalPrompter } from "../runtime/contracts.ts";
import type { TerminalApprovalOptions } from "./types/index.ts";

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
    return this.useColor ? styleText(code, text) : text;
  }

  async requestApproval(request: ApprovalRequest): Promise<"approve" | "approve_session" | "deny"> {
    const source = request.agentLabel ? `${request.agentLabel} → ${request.toolName}` : request.toolName;

    if (this.nonInteractive) {
      this.stdout.write(
        `\n${this.color(SGR_BOLD_RED, `[blocked] ${source}:`)} ${request.commandPreview} ${this.color(SGR_DIM, `(${request.reason}) — non-interactive mode.`)}\n` +
          `  ${this.color(SGR_DIM, "Tip: use --permission-mode autonomous (or /mode in REPL) to adjust permission level.")}\n`,
      );
      return "deny";
    }

    const border = this.color(SGR_YELLOW, "┌─");
    const bottom = this.color(SGR_YELLOW, "└────────────────────────────────────────────────────────────");
    const pipe = this.color(SGR_YELLOW, "│");

    this.stdout.write(`\n${border} ${this.color(SGR_BOLD_YELLOW, `Approval required · ${source}`)}\n`);
    this.stdout.write(`${pipe} ${this.color(SGR_DIM, "Reason: ")} ${request.reason}\n`);
    this.stdout.write(`${pipe} ${this.color(SGR_DIM, "Command:")} ${this.color(SGR_BOLD_WHITE, request.commandPreview)}\n`);
    this.stdout.write(
      `${pipe} ${this.color(SGR_DIM, "Tip: use /mode (ask | auto-edit | autonomous) to switch permission level.")}\n`,
    );
    this.stdout.write(`${bottom}\n`);

    const rl = readline.createInterface({
      input: this.stdin,
      output: this.stdout,
    });

    try {
      const promptText = this.color(
        SGR_BOLD_YELLOW,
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
