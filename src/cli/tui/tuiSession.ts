import { buildSystemPrompt, estimateTextTokens } from "../../core/systemPrompt.ts";
import type { Session, SubagentRun } from "../../core/types.ts";
import { runAgentTurn } from "../../runtime/runAgentTurn.ts";
import { formatContextSummary } from "../replRunner.ts";
import { handleSlashCommand } from "../slashCommands.ts";
import { runFocusedAgentTurn } from "./focusedAgentTurn.ts";
import { STYLE } from "./model.ts";
import type { RunTuiOptions, TuiSessionDisplayInput, TuiWelcomeInput } from "./types/index.ts";

export class TuiSession {
  private readonly app: RunTuiOptions["app"];
  private currentSession: Session;
  private activeController: AbortController | null = null;

  constructor(private readonly options: RunTuiOptions) {
    this.app = options.app;
    this.currentSession = options.session;
  }

  async run(): Promise<void> {
    this.initializeScreen();
    this.app.start();
    process.on("SIGINT", this.onSigint);
    try {
      await this.runPromptLoop();
    } finally {
      this.stopScreen();
    }
  }

  private initializeScreen(): void {
    this.syncStatus(this.currentSession);
    this.addWelcome();
  }

  private readonly onSigint = (): void => this.app.interrupt();

  private async runPromptLoop(): Promise<void> {
    while (await this.processNextLine()) {
      // Each iteration processes one user line and its resulting command or turn.
    }
  }

  private async processNextLine(): Promise<boolean> {
    const focusedAgent = this.findFocusedAgent();
    const line = await this.app.readLine(this.promptPrefix(focusedAgent));
    if (line === null) return false;
    if (line.trim().length === 0) return true;
    return this.processLine(line, focusedAgent);
  }

  private findFocusedAgent(): SubagentRun | undefined {
    const activeAgentId = this.currentSession.activeAgentId;
    return activeAgentId
      ? (this.currentSession.subagents ?? []).find((agent) => agent.id === activeAgentId)
      : undefined;
  }

  private promptPrefix(agent: SubagentRun | undefined): string {
    return agent ? `[${agent.agentName}] ❯ ` : "❯ ";
  }

  private async processLine(line: string, focusedAgent: SubagentRun | undefined): Promise<boolean> {
    const prompt = line.trim();
    this.showUserLine(line);
    const wasHandled = await this.processSlashCommand(prompt);
    if (this.commandExit) return false;
    if (wasHandled) return true;
    await this.executeTurn(prompt, focusedAgent);
    return true;
  }

  private showUserLine(line: string): void {
    this.app.transcript.addUser(line);
    this.app.resetScroll();
    this.app.renderNow();
  }

  private async processSlashCommand(prompt: string): Promise<boolean> {
    const result = await handleSlashCommand(prompt, {
      session: this.currentSession,
      provider: this.options.provider,
      saveModel: this.options.saveModel,
      saveReasoning: this.options.saveReasoning,
      contextWindowTokens: this.options.contextWindowTokens,
      sessionStore: this.options.deps.sessionStore,
      stdout: this.app.slashStdout(),
      ask: (question) => this.app.ask(question),
    });
    this.app.flushSink();
    this.currentSession = result.session;
    this.syncStatus(this.currentSession);
    this.commandExit = result.exit === true;
    if (result.handled && !result.exit) this.app.renderNow();
    return result.handled;
  }

  private commandExit = false;
  private async executeTurn(prompt: string, focusedAgent: SubagentRun | undefined): Promise<void> {
    this.startTurn();
    try {
      if (focusedAgent) await this.runFocusedTurn(prompt, focusedAgent);
      else await this.runMainTurn(prompt);
    } catch (error) {
      this.showTurnError(error);
    } finally {
      this.finishTurn();
    }
  }

  private startTurn(): void {
    this.activeController = new AbortController();
    this.app.setAbortHandler(() => this.activeController?.abort());
    this.app.setBusy("Thinking...");
  }

  private async runFocusedTurn(prompt: string, agent: SubagentRun): Promise<void> {
    this.currentSession = await runFocusedAgentTurn({
      app: this.app,
      session: this.currentSession,
      agent,
      userPrompt: prompt,
      options: this.options,
      signal: this.turnSignal(),
    });
  }

  private async runMainTurn(prompt: string): Promise<void> {
    const result = await runAgentTurn({
      session: this.currentSession,
      userPrompt: prompt,
      contextWindowTokens: this.options.contextWindowTokens,
      maxIterations: this.options.maxIterations,
      gitBranch: this.options.gitBranch,
      projectInstructions: this.options.projectInstructions,
      runSubagents: this.options.runSubagents,
    }, this.options.deps, this.turnSignal());
    this.currentSession = result.session;
    this.options.renderer.finishTurn();
    this.syncStatus(this.currentSession);
    if (result.aborted) this.app.transcript.addLine("[interrupted]", STYLE.warn);
    this.addContextLine();
  }

  private turnSignal(): AbortSignal {
    return this.activeController!.signal;
  }

  private addContextLine(): void {
    const context = formatContextSummary({
      promptTokens: this.currentSession.tokenUsage.lastPromptTokens,
      contextWindowTokens: this.options.contextWindowTokens,
    });
    this.app.transcript.addLine(`[context: ${context}]`, STYLE.dim);
    this.app.transcript.addBlank();
    this.app.resetScroll();
    this.app.renderNow();
  }

  private showTurnError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.app.transcript.addError(message);
    this.app.renderNow();
  }

  private finishTurn(): void {
    this.app.setAbortHandler(null);
    this.app.setBusy(undefined);
    this.activeController = null;
  }

  private stopScreen(): void {
    process.off("SIGINT", this.onSigint);
    this.app.stop({ printTranscript: true });
  }

  private syncStatus(session: Session): void {
    const input: TuiSessionDisplayInput = {
      app: this.app,
      session,
      contextWindowTokens: this.options.contextWindowTokens,
      gitBranch: this.options.gitBranch,
    };
    input.app.setStatus({
      model: input.session.model,
      reasoning: input.session.reasoningEffort,
      permissionMode: input.session.permissionMode ?? "ask",
      lastPromptTokens: input.session.tokenUsage.lastPromptTokens,
      totalTokens: input.session.tokenUsage.totalTokens,
      contextWindowTokens: input.contextWindowTokens,
      sessionId: input.session.id,
      gitBranch: input.gitBranch,
    });
  }

  private addWelcome(): void {
    const toolsChars = JSON.stringify(this.options.deps.toolRegistry.getDefinitions()).length;
    const input: TuiWelcomeInput = {
      app: this.app,
      session: this.currentSession,
      contextWindowTokens: this.options.contextWindowTokens,
      gitBranch: this.options.gitBranch,
      projectInstructions: this.options.projectInstructions,
      toolsChars,
    };
    const hasRealCount = input.session.tokenUsage.lastPromptTokens > 0;
    const initialTokens = hasRealCount ? input.session.tokenUsage.lastPromptTokens : this.estimateInitialTokens(input);
    const context = formatContextSummary({
      promptTokens: initialTokens,
      contextWindowTokens: input.contextWindowTokens,
      estimated: !hasRealCount,
    });
    const loaded = this.loadedInstructions(input);
    this.printWelcomeLines(input, context, loaded);
  }

  private estimateInitialTokens(input: TuiWelcomeInput): number {
    return estimateTextTokens(buildSystemPrompt({
      repoRoot: input.session.repoRoot,
      plan: input.session.plan,
      gitBranch: input.gitBranch,
      projectInstructions: input.projectInstructions,
    })) + Math.ceil(input.toolsChars / 4);
  }

  private loadedInstructions(input: TuiWelcomeInput): string[] {
    const loaded: string[] = [];
    if (input.projectInstructions?.agentsMd) loaded.push("AGENTS.md");
    if (input.projectInstructions?.rules.length) loaded.push(`${input.projectInstructions.rules.length} rule(s)`);
    if (input.projectInstructions?.skills.length) loaded.push(`${input.projectInstructions.skills.length} skill(s)`);
    return loaded;
  }

  private printWelcomeLines(input: TuiWelcomeInput, context: string, loaded: readonly string[]): void {
    const { session, gitBranch } = input;
    const branch = gitBranch ? ` (${gitBranch})` : "";
    this.app.transcript.addLine("◆ my-harness ready", STYLE.title);
    this.app.transcript.addLine(`  ${session.model} · reasoning ${session.reasoningEffort} · mode ${session.permissionMode ?? "ask"}`, STYLE.dim);
    this.app.transcript.addLine(`  workspace ${session.repoRoot}${branch}`, STYLE.dim);
    this.app.transcript.addLine(`  context ${context}`, STYLE.dim);
    if (loaded.length) this.app.transcript.addLine(`  loaded ${loaded.join(" · ")}`, STYLE.dim);
    this.app.transcript.addLine("  Enter sends · Shift+Enter / Alt/Option+Enter / \\ + Enter adds a newline · / for commands", STYLE.system);
    this.app.transcript.addLine("  Type /help for commands. The transcript is printed when you exit.", STYLE.system);
    this.app.transcript.addBlank();
  }
}
