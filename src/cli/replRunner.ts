import readlinePromises from "node:readline/promises";
import { buildSystemPrompt, estimateTextTokens } from "../core/systemPrompt.ts";
import type { ProjectInstructions, Session, SubagentRun, SubagentTaskInput, SubagentTaskOutput } from "../core/types.ts";
import { type RunAgentTurnDeps, runAgentTurn } from "../runtime/runAgentTurn.ts";
import { ScopedToolRegistry } from "../tools/scopedToolRegistry.ts";
import { readTtyPromptInput } from "./replInput.ts";
import { handleSlashCommand } from "./slashCommands.ts";
import type { TerminalRenderer } from "./terminalRenderer.ts";

export interface ReplOptions {
  readonly session: Session;
  readonly provider?: string;
  readonly contextWindowTokens: number;
  readonly maxIterations: number;
  readonly gitBranch?: string;
  readonly projectInstructions?: ProjectInstructions;
  readonly renderer: TerminalRenderer;
  readonly deps: RunAgentTurnDeps;
  readonly runSubagents?: (
    tasks: readonly SubagentTaskInput[],
    getSession: () => Session,
    updateSession: (updater: (session: Session) => Session) => void,
    signal?: AbortSignal,
  ) => Promise<readonly SubagentTaskOutput[]>;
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
    `${border}│${reset} ${dim}Model:${reset}     ${session.model} ${dim}(reasoning: ${session.reasoningEffort} · mode: ${session.permissionMode ?? "ask"})${reset}`,
    `${border}│${reset} ${dim}Context:${reset}   ${contextText}`,
    `${border}│${reset} ${dim}Workspace:${reset} ${session.repoRoot}${dim}${branchSuffix}${reset}`,
  ];

  if (loadedParts.length > 0) {
    lines.push(`${border}│${reset} ${dim}Loaded:${reset}    ${loadedParts.join(" · ")}`);
  }

  lines.push(
    `${border}╰──────────────────────────────────────────────────────────────╯${reset}`,
    `${dim}Enter to send · Shift+Enter or \\+Enter for newline · / for commands · /exit to quit${reset}`,
    "",
  );

  return lines.join("\n");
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

  const nonTtyRl = process.stdin.isTTY
    ? null
    : readlinePromises.createInterface({
        input: process.stdin,
        output: process.stdout,
      });

  const askOneLine = async (question: string): Promise<string> => {
    if (nonTtyRl) return nonTtyRl.question(question);
    const rl = readlinePromises.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      return await rl.question(question);
    } finally {
      rl.close();
    }
  };

  const inputHistory: string[] = [];
  let activeController: AbortController | null = null;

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
      const focusedSubagent = currentSession.activeAgentId
        ? (currentSession.subagents ?? []).find((s) => s.id === currentSession.activeAgentId)
        : undefined;
      const promptPrefix = focusedSubagent
        ? `[agent:${focusedSubagent.agentName} (${focusedSubagent.id})] > `
        : "> ";

      let line: string;
      try {
        if (process.stdin.isTTY) {
          const rawInput = await readTtyPromptInput({
            promptPrefix,
            history: inputHistory,
            useColor,
          });
          if (rawInput === null) break;
          line = rawInput;
        } else {
          line = await nonTtyRl!.question(promptPrefix);
        }
      } catch {
        break;
      }

      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      if (inputHistory[inputHistory.length - 1] !== line) {
        inputHistory.push(line);
      }

      const slash = await handleSlashCommand(trimmed, {
        session: currentSession,
        provider: options.provider,
        contextWindowTokens: options.contextWindowTokens,
        sessionStore: options.deps.sessionStore,
        stdout,
        ask: askOneLine,
      });
      currentSession = slash.session;
      if (slash.exit) break;
      if (slash.handled) continue;

      options.renderer.renderStatusBar(
        currentSession.model,
        currentSession.reasoningEffort,
        currentSession.permissionMode ?? "ask",
        currentSession.tokenUsage,
        options.contextWindowTokens,
      );

      activeController = new AbortController();
      try {
        if (focusedSubagent) {
          const subSession: Session = {
            id: currentSession.id,
            repoRoot: currentSession.repoRoot,
            model: focusedSubagent.model,
            reasoningEffort: focusedSubagent.reasoningEffort,
            permissionMode: currentSession.permissionMode ?? "ask",
            messages: focusedSubagent.messages,
            plan: null,
            tokenUsage: focusedSubagent.tokenUsage,
            updatedAt: focusedSubagent.updatedAt,
          };
          const scopedRegistry = new ScopedToolRegistry(options.deps.toolRegistry, {
            allowedTools: focusedSubagent.allowedTools,
            depth: focusedSubagent.depth,
            maxDepth: focusedSubagent.depth,
          });
          const subResult = await runAgentTurn(
            {
              session: subSession,
              userPrompt: trimmed,
              contextWindowTokens: options.contextWindowTokens,
              maxIterations: options.maxIterations,
              systemPromptOverride: focusedSubagent.systemPrompt,
              depth: focusedSubagent.depth,
              maxDepth: focusedSubagent.depth,
              agentId: focusedSubagent.id,
              agentName: focusedSubagent.agentName,
              agentLabel: `agent:${focusedSubagent.agentName} (${focusedSubagent.id})`,
              parentAgentId: "main",
              disableSessionPersistence: true,
            },
            { ...options.deps, toolRegistry: scopedRegistry },
            activeController.signal,
          );
          const updatedSub: SubagentRun = {
            ...focusedSubagent,
            status: subResult.aborted ? "aborted" : "completed",
            messages: subResult.session.messages,
            tokenUsage: subResult.session.tokenUsage,
            summary: subResult.finalText,
            updatedAt: options.deps.clock.now().toISOString(),
          };
          currentSession = {
            ...currentSession,
            subagents: (currentSession.subagents ?? []).map((s) => (s.id === updatedSub.id ? updatedSub : s)),
            updatedAt: updatedSub.updatedAt,
          };
          await options.deps.sessionStore.save(currentSession);
          options.renderer.finishTurn();
          const subCtx = formatContextSummary(
            updatedSub.tokenUsage.lastPromptTokens,
            options.contextWindowTokens,
          );
          stdout.write(`${dim}[agent:${updatedSub.agentName} context: ${subCtx}]${reset}\n\n`);
          continue;
        }

        const result = await runAgentTurn(
          {
            session: currentSession,
            userPrompt: trimmed,
            contextWindowTokens: options.contextWindowTokens,
            maxIterations: options.maxIterations,
            gitBranch: options.gitBranch,
            projectInstructions: options.projectInstructions,
            runSubagents: options.runSubagents,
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
    process.off("SIGINT", onSigint);
    nonTtyRl?.close();
  }
}
