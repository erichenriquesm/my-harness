import { buildSystemPrompt, estimateTextTokens } from "../../core/systemPrompt.ts";
import type {
  ProjectInstructions,
  Session,
  SubagentRun,
  SubagentTaskInput,
  SubagentTaskOutput,
} from "../../core/types.ts";
import { type RunAgentTurnDeps, runAgentTurn } from "../../runtime/runAgentTurn.ts";
import { ScopedToolRegistry } from "../../tools/scopedToolRegistry.ts";
import { formatContextSummary } from "../replRunner.ts";
import { handleSlashCommand } from "../slashCommands.ts";
import type { TuiApp } from "./app.ts";
import { STYLE } from "./model.ts";
import type { TuiRenderer } from "./renderer.ts";

export interface RunTuiOptions {
  readonly session: Session;
  readonly provider?: string;
  readonly contextWindowTokens: number;
  readonly maxIterations: number;
  readonly gitBranch?: string;
  readonly projectInstructions?: ProjectInstructions;
  readonly app: TuiApp;
  readonly renderer: TuiRenderer;
  readonly deps: RunAgentTurnDeps;
  readonly runSubagents?: (
    tasks: readonly SubagentTaskInput[],
    getSession: () => Session,
    updateSession: (updater: (session: Session) => Session) => void,
    signal?: AbortSignal,
  ) => Promise<readonly SubagentTaskOutput[]>;
}

function syncStatus(app: TuiApp, session: Session, contextWindowTokens: number, gitBranch?: string): void {
  app.setStatus({
    model: session.model,
    reasoning: session.reasoningEffort,
    permissionMode: session.permissionMode ?? "ask",
    lastPromptTokens: session.tokenUsage.lastPromptTokens,
    totalTokens: session.tokenUsage.totalTokens,
    contextWindowTokens,
    sessionId: session.id,
    gitBranch,
  });
}

function addWelcome(
  app: TuiApp,
  session: Session,
  contextWindowTokens: number,
  gitBranch: string | undefined,
  projectInstructions: ProjectInstructions | undefined,
  toolsChars: number,
): void {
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
      ) + Math.ceil(toolsChars / 4);
  const contextText = formatContextSummary(initialTokens, contextWindowTokens, !hasRealCount);

  const loaded: string[] = [];
  if (projectInstructions?.agentsMd) loaded.push("AGENTS.md");
  if (projectInstructions && projectInstructions.rules.length > 0) {
    loaded.push(`${projectInstructions.rules.length} rule(s)`);
  }
  if (projectInstructions && projectInstructions.skills.length > 0) {
    loaded.push(`${projectInstructions.skills.length} skill(s)`);
  }

  const branch = gitBranch ? ` (${gitBranch})` : "";
  // The welcome banner is the first transcript line so the top of the scroll
  // range starts exactly at the harness header, with no blank row above it.
  app.transcript.addLine("◆ my-harness ready", STYLE.title);
  app.transcript.addLine(
    `  ${session.model} · reasoning ${session.reasoningEffort} · mode ${session.permissionMode ?? "ask"}`,
    STYLE.dim,
  );
  app.transcript.addLine(`  workspace ${session.repoRoot}${branch}`, STYLE.dim);
  app.transcript.addLine(`  context ${contextText}`, STYLE.dim);
  if (loaded.length > 0) app.transcript.addLine(`  loaded ${loaded.join(" · ")}`, STYLE.dim);
  app.transcript.addLine(
    "  Enter sends · Shift+Enter / Alt/Option+Enter / \\ + Enter adds a newline · / for commands",
    STYLE.system,
  );
  app.transcript.addLine("  Type /help for commands. The transcript is printed when you exit.", STYLE.system);
  app.transcript.addBlank();
}

export async function runTui(options: RunTuiOptions): Promise<void> {
  const { app } = options;
  let currentSession = options.session;

  syncStatus(app, currentSession, options.contextWindowTokens, options.gitBranch);
  const toolsChars = JSON.stringify(options.deps.toolRegistry.getDefinitions()).length;
  addWelcome(
    app,
    currentSession,
    options.contextWindowTokens,
    options.gitBranch,
    options.projectInstructions,
    toolsChars,
  );

  app.start();

  let activeController: AbortController | null = null;
  const onSigint = () => {
    activeController?.abort();
  };
  process.on("SIGINT", onSigint);

  try {
    while (true) {
      const focusedSubagent = currentSession.activeAgentId
        ? (currentSession.subagents ?? []).find((subagent) => subagent.id === currentSession.activeAgentId)
        : undefined;
      const promptPrefix = focusedSubagent
        ? `[${focusedSubagent.agentName}] ❯ `
        : "❯ ";

      const line = await app.readLine(promptPrefix);
      if (line === null) break;

      const trimmed = line.trim();
      if (trimmed.length === 0) continue;

      app.transcript.addUser(line);
      app.resetScroll();
      app.renderNow();

      const slash = await handleSlashCommand(trimmed, {
        session: currentSession,
        provider: options.provider,
        contextWindowTokens: options.contextWindowTokens,
        sessionStore: options.deps.sessionStore,
        stdout: app.slashStdout(),
        ask: (question) => app.ask(question),
      });
      app.flushSink();
      currentSession = slash.session;
      syncStatus(app, currentSession, options.contextWindowTokens, options.gitBranch);
      if (slash.exit) break;
      if (slash.handled) {
        app.renderNow();
        continue;
      }

      activeController = new AbortController();
      app.setAbortHandler(() => activeController?.abort());
      app.setBusy("Thinking...");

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
          const updated: SubagentRun = {
            ...focusedSubagent,
            status: subResult.aborted ? "aborted" : "completed",
            messages: subResult.session.messages,
            tokenUsage: subResult.session.tokenUsage,
            summary: subResult.finalText,
            updatedAt: options.deps.clock.now().toISOString(),
          };
          currentSession = {
            ...currentSession,
            subagents: (currentSession.subagents ?? []).map((subagent) =>
              subagent.id === updated.id ? updated : subagent
            ),
            updatedAt: updated.updatedAt,
          };
          await options.deps.sessionStore.save(currentSession);
          options.renderer.finishTurn();
          const subContext = formatContextSummary(
            updated.tokenUsage.lastPromptTokens,
            options.contextWindowTokens,
          );
          app.transcript.addLine(`[agent:${updated.agentName} context: ${subContext}]`, STYLE.dim);
          app.transcript.addBlank();
          app.resetScroll();
          app.renderNow();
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
        syncStatus(app, currentSession, options.contextWindowTokens, options.gitBranch);

        if (result.aborted) {
          app.transcript.addLine("[interrupted]", STYLE.warn);
        }
        const contextSummary = formatContextSummary(
          currentSession.tokenUsage.lastPromptTokens,
          options.contextWindowTokens,
        );
        app.transcript.addLine(`[context: ${contextSummary}]`, STYLE.dim);
        app.transcript.addBlank();
        app.resetScroll();
        app.renderNow();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        app.transcript.addError(message);
        app.renderNow();
      } finally {
        app.setAbortHandler(null);
        app.setBusy(undefined);
        activeController = null;
      }
    }
  } finally {
    process.off("SIGINT", onSigint);
    app.stop({ printTranscript: true });
  }
}
