import readline from "node:readline";
import readlinePromises from "node:readline/promises";
import { buildSystemPrompt, estimateTextTokens } from "../core/systemPrompt.ts";
import type { ProjectInstructions, Session } from "../core/types.ts";
import { type RunAgentTurnDeps, runAgentTurn } from "../runtime/runAgentTurn.ts";
import { filterSlashCommands, handleSlashCommand, SLASH_COMMANDS } from "./slashCommands.ts";
import type { TerminalRenderer } from "./terminalRenderer.ts";

export interface ReplOptions {
  readonly session: Session;
  readonly contextWindowTokens: number;
  readonly maxIterations: number;
  readonly gitBranch?: string;
  readonly projectInstructions?: ProjectInstructions;
  readonly renderer: TerminalRenderer;
  readonly deps: RunAgentTurnDeps;
}

export function formatContextSummary(
  promptTokens: number,
  contextWindowTokens: number,
  estimated = false,
): string {
  const pct = contextWindowTokens > 0
    ? ((promptTokens / contextWindowTokens) * 100).toFixed(1)
    : "0.0";
  const prefix = estimated && promptTokens > 0 ? "~" : "";
  return `${prefix}${promptTokens.toLocaleString("en-US")} / ${contextWindowTokens.toLocaleString("en-US")} tokens (${pct}%)`;
}

export function formatReplWelcome(
  session: Session,
  contextWindowTokens: number,
  gitBranch?: string,
  useColor = true,
  projectInstructions?: ProjectInstructions,
  toolDefinitionsCountOrChars = 0,
): string {
  const accent = useColor ? "\x1b[1;36m" : "";
  const dim = useColor ? "\x1b[90m" : "";
  const reset = useColor ? "\x1b[0m" : "";
  const border = useColor ? "\x1b[36m" : "";

  const branchSuffix = gitBranch ? ` (${gitBranch})` : "";
  const hasRealCount = session.tokenUsage.lastPromptTokens > 0;
  const initialTokens = hasRealCount
    ? session.tokenUsage.lastPromptTokens
    : estimateTextTokens(
        buildSystemPrompt({
          repoRoot: session.repoRoot,
          plan: session.plan,
          gitBranch,
          projectInstructions,
        }),
      ) + Math.ceil(toolDefinitionsCountOrChars / 4);
  const contextText = formatContextSummary(initialTokens, contextWindowTokens, !hasRealCount);

  const loadedParts: string[] = [];
  if (projectInstructions?.agentsMd) loadedParts.push("AGENTS.md");
  if (projectInstructions && projectInstructions.rules.length > 0) {
    loadedParts.push(`${projectInstructions.rules.length} rule(s)`);
  }
  if (projectInstructions && projectInstructions.skills.length > 0) {
    loadedParts.push(`${projectInstructions.skills.length} skill(s)`);
  }

  const lines = [
    "",
    `${border}╭─── ${accent}my-harness${reset}${border} ───────────────────────────────────────────╮${reset}`,
    `${border}│${reset} ${dim}Session:${reset}   ${session.id}`,
    `${border}│${reset} ${dim}Model:${reset}     ${session.model} ${dim}(reasoning: ${session.reasoningEffort})${reset}`,
    `${border}│${reset} ${dim}Context:${reset}   ${contextText}`,
    `${border}│${reset} ${dim}Workspace:${reset} ${session.repoRoot}${dim}${branchSuffix}${reset}`,
  ];

  if (loadedParts.length > 0) {
    lines.push(`${border}│${reset} ${dim}Loaded:${reset}    ${loadedParts.join(" · ")}`);
  }

  lines.push(
    `${border}╰──────────────────────────────────────────────────────────────╯${reset}`,
    `${dim}Type / for commands · /model to switch · /exit to quit${reset}`,
    "",
  );

  return lines.join("\n");
}

function clearSuggestionsBelow(stdout: NodeJS.WriteStream): void {
  stdout.write("\x1b[s\n\x1b[J\x1b[u");
}

function renderSuggestionsBelow(stdout: NodeJS.WriteStream, line: string): void {
  const matches = filterSlashCommands(line);
  if (matches.length === 0) {
    clearSuggestionsBelow(stdout);
    return;
  }

  const lines = matches.map((item) => `  \x1b[36m${item.usage.padEnd(22)}\x1b[0m \x1b[90m${item.description}\x1b[0m`);
  stdout.write(`\x1b[s\n\x1b[J${lines.join("\n")}\x1b[u`);
}

export async function runRepl(options: ReplOptions): Promise<void> {
  let currentSession = options.session;
  const stdout = process.stdout;
  const useColor = !process.env.NO_COLOR;
  const dim = useColor ? "\x1b[90m" : "";
  const reset = useColor ? "\x1b[0m" : "";

  const toolsChars = JSON.stringify(options.deps.toolRegistry.getDefinitions()).length;
  stdout.write(
    `${formatReplWelcome(currentSession, options.contextWindowTokens, options.gitBranch, useColor, options.projectInstructions, toolsChars)}\n`,
  );

  const rl = readlinePromises.createInterface({
    input: process.stdin,
    output: process.stdout,
    completer: (line: string): [string[], string] => {
      if (!line.startsWith("/")) return [[], line];
      const hits = SLASH_COMMANDS.map((c) => c.name).filter((name) => name.startsWith(line));
      return [hits, line];
    },
  });

  if (process.stdin.isTTY) {
    readline.emitKeypressEvents(process.stdin, rl);
  }

  let suggestingEnabled = true;
  let activeController: AbortController | null = null;

  const onKeypress = (_str: string, key?: { name?: string }) => {
    if (!suggestingEnabled || !process.stdin.isTTY) return;
    if (key?.name === "return" || key?.name === "enter") {
      clearSuggestionsBelow(stdout);
      return;
    }
    queueMicrotask(() => {
      if (!suggestingEnabled) return;
      renderSuggestionsBelow(stdout, rl.line);
    });
  };

  if (process.stdin.isTTY) {
    process.stdin.on("keypress", onKeypress);
  }

  const onSigint = () => {
    if (activeController) {
      options.renderer.clearTransient();
      activeController.abort();
      stdout.write("\n[interrupted]\n");
    }
  };
  process.on("SIGINT", onSigint);

  try {
    while (true) {
      suggestingEnabled = true;
      let line: string;
      try {
        line = await rl.question("> ");
      } catch {
        break;
      }

      if (process.stdin.isTTY) {
        clearSuggestionsBelow(stdout);
      }
      suggestingEnabled = false;

      const trimmed = line.trim();
      if (trimmed.length === 0) continue;

      const slash = await handleSlashCommand(trimmed, {
        session: currentSession,
        contextWindowTokens: options.contextWindowTokens,
        sessionStore: options.deps.sessionStore,
        stdout,
        ask: (question) => rl.question(question),
      });
      currentSession = slash.session;
      if (slash.exit) break;
      if (slash.handled) continue;

      activeController = new AbortController();
      try {
        const result = await runAgentTurn(
          {
            session: currentSession,
            userPrompt: trimmed,
            contextWindowTokens: options.contextWindowTokens,
            maxIterations: options.maxIterations,
            gitBranch: options.gitBranch,
            projectInstructions: options.projectInstructions,
          },
          options.deps,
          activeController.signal,
        );
        currentSession = result.session;
        options.renderer.finishTurn();
        const contextSummary = formatContextSummary(
          currentSession.tokenUsage.lastPromptTokens,
          options.contextWindowTokens,
        );
        stdout.write(`${dim}[context: ${contextSummary}]${reset}\n\n`);
      } catch (error) {
        options.renderer.clearTransient();
        const msg = error instanceof Error ? error.message : String(error);
        process.stderr.write(`\n[error] ${msg}\n`);
      } finally {
        options.renderer.clearTransient();
        activeController = null;
      }
    }
  } finally {
    if (process.stdin.isTTY) {
      process.stdin.off("keypress", onKeypress);
    }
    process.off("SIGINT", onSigint);
    rl.close();
  }
}
