import { ANSI_DIM, ANSI_RESET } from "./terminalSequences.ts";
import readlinePromises from "node:readline/promises";
import type { Session, SubagentRun } from "../core/types.ts";
import { runAgentTurn } from "../runtime/runAgentTurn.ts";
import { ScopedToolRegistry } from "../tools/scopedToolRegistry.ts";
import { readTtyPromptInput } from "./replInput.ts";
import { formatContextSummary, formatReplWelcome } from "./replWelcome.ts";
export { formatContextSummary, formatReplWelcome } from "./replWelcome.ts";
import { handleSlashCommand } from "./slashCommands.ts";
import type { TerminalRenderer } from "./terminalRenderer.ts";
import type { ReplOptions } from "./types/index.ts";

export type { ReplOptions } from "./types/index.ts";

export async function runRepl(options: ReplOptions): Promise<void> {
  let currentSession = options.session;
  const stdout = process.stdout;
  const useColor = !process.env.NO_COLOR;
  const dim = useColor ? ANSI_DIM : "";
  const reset = useColor ? ANSI_RESET : "";

  const toolsChars = JSON.stringify(options.deps.toolRegistry.getDefinitions()).length;
  stdout.write(
    `${formatReplWelcome({
      session: currentSession,
      contextWindowTokens: options.contextWindowTokens,
      gitBranch: options.gitBranch,
      useColor,
      projectInstructions: options.projectInstructions,
      toolDefinitionsChars: toolsChars,
    })}\n`,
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
        saveModel: options.saveModel,
        saveReasoning: options.saveReasoning,
        contextWindowTokens: options.contextWindowTokens,
        sessionStore: options.deps.sessionStore,
        stdout,
        ask: askOneLine,
      });
      currentSession = slash.session;
      if (slash.exit) break;
      if (slash.handled) continue;

      options.renderer.renderStatusBar(
        {
          model: currentSession.model,
          reasoning: currentSession.reasoningEffort,
          permissionMode: currentSession.permissionMode ?? "ask",
          lastPromptTokens: currentSession.tokenUsage.lastPromptTokens,
          totalTokens: currentSession.tokenUsage.totalTokens,
          contextWindowTokens: options.contextWindowTokens,
        },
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
          const subCtx = formatContextSummary({
            promptTokens: updatedSub.tokenUsage.lastPromptTokens,
            contextWindowTokens: options.contextWindowTokens,
          });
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
        const contextSummary = formatContextSummary({
          promptTokens: currentSession.tokenUsage.lastPromptTokens,
          contextWindowTokens: options.contextWindowTokens,
        });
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
