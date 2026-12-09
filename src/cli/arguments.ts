export interface ParsedArgs {
  readonly subcommand?: "config";
  readonly continueLatest: boolean;
  readonly resumeSessionId?: string;
  readonly providerOverride?: string;
  readonly modelOverride?: string;
  readonly apiKeyOverride?: string;
  readonly reasoningOverride?: string;
  readonly permissionModeOverride?: string;
  readonly nonInteractive: boolean;
  readonly noTui: boolean;
  readonly help: boolean;
  readonly prompt?: string;
}

export function parseCliArgs(argv: readonly string[]): ParsedArgs {
  let subcommand: "config" | undefined;
  let continueLatest = false;
  let resumeSessionId: string | undefined;
  let providerOverride: string | undefined;
  let modelOverride: string | undefined;
  let apiKeyOverride: string | undefined;
  let reasoningOverride: string | undefined;
  let permissionModeOverride: string | undefined;
  let nonInteractive = false;
  let noTui = false;
  let help = false;
  const positional: string[] = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? "";
    if (index === 0 && arg === "config") { subcommand = "config"; continue; }
    if (arg === "--continue" || arg === "-c") { continueLatest = true; continue; }
    if (arg === "--non-interactive") { nonInteractive = true; continue; }
    if (arg === "--no-tui") { noTui = true; continue; }
    if (arg === "--help" || arg === "-h") { help = true; continue; }
    if (arg === "--resume" && argv[index + 1]) { resumeSessionId = argv[++index]; continue; }
    if (arg === "--provider" && argv[index + 1]) { providerOverride = argv[++index]; continue; }
    if (arg === "--model" && argv[index + 1]) { modelOverride = argv[++index]; continue; }
    if (arg === "--api-key" && argv[index + 1]) { apiKeyOverride = argv[++index]; continue; }
    if (arg === "--reasoning" && argv[index + 1]) { reasoningOverride = argv[++index]; continue; }
    if (arg === "--permission-mode" && argv[index + 1]) {
      permissionModeOverride = argv[++index];
      continue;
    }
    positional.push(arg);
  }

  return {
    subcommand,
    continueLatest,
    resumeSessionId,
    providerOverride,
    modelOverride,
    apiKeyOverride,
    reasoningOverride,
    permissionModeOverride,
    nonInteractive,
    noTui,
    help,
    prompt: positional.length ? positional.join(" ") : undefined,
  };
}

export function writeCliHelp(): void {
  process.stdout.write(
    [
      "Usage: harness [options] [prompt]",
      "       harness config [--provider <name>] [--model <id>] [--api-key <key>] [--reasoning <level>] [--permission-mode <mode>]",
      "",
      "Options:",
      "  --continue, -c             Resume latest session for current repository",
      "  --resume <id>              Resume specific session by ID",
      "  --provider <name>          LLM provider adapter (gemini | anthropic | openai)",
      "  --model <id>               Override configured model ID",
      "  --api-key <key>            Set API key (used with `harness config`)",
      "  --reasoning <level>        Set reasoning (off | low | medium | high | auto)",
      "  --permission-mode <mode>   Set permission mode (ask | auto-edit | autonomous)",
      "  --non-interactive          Auto-deny sensitive commands without prompting",
      "  --no-tui                   Disable the full-screen TUI and use the classic REPL",
      "  --help, -h                 Show this help",
      "",
    ].join("\n"),
  );
}
