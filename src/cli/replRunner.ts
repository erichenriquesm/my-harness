import readline from "node:readline";
import readlinePromises from "node:readline/promises";
import type { Session } from "../core/types.ts";
import { type RunAgentTurnDeps, runAgentTurn } from "../runtime/runAgentTurn.ts";
import { filterSlashCommands, handleSlashCommand, SLASH_COMMANDS } from "./slashCommands.ts";
import type { TerminalRenderer } from "./terminalRenderer.ts";

export interface ReplOptions {
  readonly session: Session;
  readonly contextWindowTokens: number;
  readonly maxIterations: number;
  readonly gitBranch?: string;
  readonly renderer: TerminalRenderer;
  readonly deps: RunAgentTurnDeps;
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
  stdout.write(`my-harness (${currentSession.model} · reasoning=${currentSession.reasoningEffort})\n`);
  stdout.write(`Workspace: ${currentSession.repoRoot}\nType / for commands or /exit to quit.\n\n`);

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
          },
          options.deps,
          activeController.signal,
        );
        currentSession = result.session;
        options.renderer.finishTurn();
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        process.stderr.write(`\n[error] ${msg}\n`);
      } finally {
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
