#!/usr/bin/env bun
import crypto from "node:crypto";
import readlinePromises from "node:readline/promises";
import { runOneShot } from "./cli/oneShotRunner.ts";
import { runRepl } from "./cli/replRunner.ts";
import { TerminalApprovalPrompter } from "./cli/terminalApprovalPrompter.ts";
import { TerminalRenderer } from "./cli/terminalRenderer.ts";
import { TuiApp } from "./cli/tui/app.ts";
import { TuiApprovalPrompter } from "./cli/tui/approval.ts";
import { TuiRenderer } from "./cli/tui/renderer.ts";
import { runTui } from "./cli/tui/runner.ts";
import { loadConfig, readUserConfig, saveUserConfig } from "./config/loadConfig.ts";
import type { PermissionMode, ReasoningEffort } from "./core/types.ts";
import { createLlmProvider } from "./llm/providerRegistry.ts";
import type { ApprovalPrompter, Clock, IdGenerator, LlmProvider, UiRenderer } from "./runtime/contracts.ts";
import { SerializedApprovalPrompter } from "./runtime/serializedApprovalPrompter.ts";
import { openOrCreateSession } from "./runtime/sessionManager.ts";
import { orchestrateSubagents } from "./runtime/subagentOrchestrator.ts";
import { JsonSessionStore } from "./storage/jsonSessionStore.ts";
import { JsonlAuditLogger } from "./storage/jsonlAuditLogger.ts";
import { loadProjectInstructions } from "./storage/projectInstructionsLoader.ts";
import { resolveRepoRoot } from "./storage/repoResolver.ts";
import { DefineAgentTool, InvokeAgentTool, OrchestrateAgentsTool } from "./tools/agentTools.ts";
import { ApplyPatchTool } from "./tools/applyPatch.ts";
import { EditFileTool } from "./tools/editFile.ts";
import { FindFilesTool } from "./tools/findFiles.ts";
import { GitTool } from "./tools/gitTool.ts";
import { ListDirectoryTool } from "./tools/listDirectory.ts";
import { ReadFileTool } from "./tools/readFile.ts";
import { RunCommandTool } from "./tools/runCommand.ts";
import { SearchTextTool } from "./tools/searchText.ts";
import { DefaultToolRegistry } from "./tools/toolRegistry.ts";
import { UpdatePlanTool } from "./tools/updatePlan.ts";
import { WriteFileTool } from "./tools/writeFile.ts";

interface ParsedArgs {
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

function parseCliArgs(argv: readonly string[]): ParsedArgs {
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

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (i === 0 && arg === "config") {
      subcommand = "config";
      continue;
    }
    if (arg === "--continue" || arg === "-c") {
      continueLatest = true;
      continue;
    }
    if (arg === "--non-interactive") {
      nonInteractive = true;
      continue;
    }
    if (arg === "--no-tui") {
      noTui = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }
    if (arg === "--resume" && argv[i + 1]) {
      resumeSessionId = argv[++i];
      continue;
    }
    if (arg === "--provider" && argv[i + 1]) {
      providerOverride = argv[++i];
      continue;
    }
    if (arg === "--model" && argv[i + 1]) {
      modelOverride = argv[++i];
      continue;
    }
    if (arg === "--api-key" && argv[i + 1]) {
      apiKeyOverride = argv[++i];
      continue;
    }
    if (arg === "--reasoning" && argv[i + 1]) {
      reasoningOverride = argv[++i];
      continue;
    }
    if (arg === "--permission-mode" && argv[i + 1]) {
      permissionModeOverride = argv[++i];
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
    prompt: positional.length > 0 ? positional.join(" ") : undefined,
  };
}

async function detectGitBranch(repoRoot: string): Promise<string | undefined> {
  try {
    const proc = Bun.spawn(["git", "rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: repoRoot,
      stdout: "pipe",
      stderr: "ignore",
    });
    if ((await proc.exited) === 0) {
      const branch = (await new Response(proc.stdout).text()).trim();
      return branch.length > 0 ? branch : undefined;
    }
  } catch {
    // Ignore if not a git repo.
  }
  return undefined;
}

export interface RunCliOverrides {
  readonly cwd?: string;
  readonly env?: Record<string, string | undefined>;
  readonly llmProvider?: LlmProvider;
}

export async function runCli(argv: readonly string[], overrides: RunCliOverrides = {}): Promise<number> {
  const args = parseCliArgs(argv);
  if (args.help) {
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
        "  --api-key <key>            Save API key (used with `harness config`)",
        "  --reasoning <level>        Set reasoning (off | low | medium | high | auto)",
        "  --permission-mode <mode>   Set permission mode (ask | auto-edit | autonomous)",
        "  --non-interactive          Auto-deny sensitive commands without prompting",
        "  --no-tui                   Disable the full-screen TUI and use the classic REPL",
        "  --help, -h                 Show help",
        "",
      ].join("\n"),
    );
    return 0;
  }

  const env = overrides.env ?? process.env;
  if (args.subcommand === "config") {
    const hasFlags =
      args.providerOverride !== undefined ||
      args.modelOverride !== undefined ||
      args.apiKeyOverride !== undefined ||
      args.reasoningOverride !== undefined ||
      args.permissionModeOverride !== undefined;

    if (hasFlags) {
      const configPath = await saveUserConfig(
        {
          provider: args.providerOverride,
          model: args.modelOverride,
          apiKey: args.apiKeyOverride,
          reasoningEffort: args.reasoningOverride as ReasoningEffort | undefined,
          permissionMode: args.permissionModeOverride as PermissionMode | undefined,
        },
        env.HARNESS_HOME,
      );
      process.stdout.write(`Saved global config to ${configPath}\n`);
      return 0;
    }

    const current = await readUserConfig(env.HARNESS_HOME);
    const maskedKey = current.apiKey
      ? `${current.apiKey.slice(0, 4)}...${current.apiKey.slice(-4)}`
      : "(not set)";

    if (!process.stdin.isTTY) {
      process.stdout.write(
        `provider: ${current.provider ?? "gemini"}\nmodel: ${current.model ?? "(not set)"}\napiKey: ${maskedKey}\n`,
      );
      return 0;
    }

    const rl = readlinePromises.createInterface({ input: process.stdin, output: process.stdout });
    try {
      const providerInput = (
        await rl.question(`Provider [gemini/anthropic/openai] (${current.provider ?? "gemini"}): `)
      ).trim();
      const provider = providerInput || current.provider || "gemini";
      const defaultModel =
        provider === "anthropic" || provider === "claude"
          ? "claude-sonnet-4-20250514"
          : provider === "openai" || provider === "gpt"
            ? "gpt-4o"
            : "gemini-3.5-flash-lite";
      const modelInput = (
        await rl.question(`Model (${current.model ?? defaultModel}): `)
      ).trim();
      const model = modelInput || current.model || defaultModel;
      const apiKeyInput = (
        await rl.question(`API Key (${maskedKey}, Enter to keep): `)
      ).trim();
      const configPath = await saveUserConfig(
        {
          provider,
          model,
          ...(apiKeyInput ? { apiKey: apiKeyInput } : {}),
        },
        env.HARNESS_HOME,
      );
      process.stdout.write(`Saved global config to ${configPath}\n`);
      return 0;
    } finally {
      rl.close();
    }
  }

  const config = await loadConfig({
    env,
    harnessHomeDir: env.HARNESS_HOME,
    providerOverride: args.providerOverride,
    modelOverride: args.modelOverride,
    reasoningOverride: args.reasoningOverride,
    permissionModeOverride: args.permissionModeOverride,
  });

  const clock: Clock = { now: () => new Date() };
  const idGenerator: IdGenerator = { next: () => crypto.randomUUID() };
  const repoRoot = await resolveRepoRoot(overrides.cwd ?? process.cwd());
  const [gitBranch, projectInstructions] = await Promise.all([
    detectGitBranch(repoRoot),
    loadProjectInstructions(repoRoot),
  ]);

  const sessionStore = new JsonSessionStore(config.harnessHomeDir);
  const auditLogger = new JsonlAuditLogger(config.harnessHomeDir, repoRoot, [config.apiKey]);
  const session = await openOrCreateSession(
    {
      repoRoot,
      model: config.model,
      reasoningEffort: config.reasoningEffort,
      permissionMode: config.permissionMode,
      continueLatest: args.continueLatest,
      resumeSessionId: args.resumeSessionId,
    },
    { sessionStore, clock, idGenerator },
  );

  const baseTools = [
    new ReadFileTool(),
    new ListDirectoryTool(),
    new SearchTextTool(),
    new FindFilesTool(),
    new WriteFileTool(),
    new EditFileTool(),
    new ApplyPatchTool(),
    new UpdatePlanTool(),
    new RunCommandTool(config.commandTimeoutMs),
    new GitTool(),
  ];

  const baseRegistryForDefine = new DefaultToolRegistry(baseTools);
  const toolRegistry = new DefaultToolRegistry([
    ...baseTools,
    new DefineAgentTool({ baseRegistry: baseRegistryForDefine, auditLogger, clock }),
    new InvokeAgentTool(),
    new OrchestrateAgentsTool(),
  ]);

  const baseUrlByProvider = new Map<string, string | undefined>([
    ["gemini", env.GEMINI_BASE_URL],
    ["anthropic", env.ANTHROPIC_BASE_URL],
    ["claude", env.ANTHROPIC_BASE_URL],
    ["openai", env.OPENAI_BASE_URL],
    ["gpt", env.OPENAI_BASE_URL],
  ]);

  const llmProvider =
    overrides.llmProvider ??
    createLlmProvider({
      provider: config.provider,
      apiKey: config.apiKey,
      baseUrl: baseUrlByProvider.get(config.provider),
      idGenerator,
    });

  const tuiEnabled =
    !args.prompt &&
    !args.noTui &&
    Boolean(process.stdin.isTTY) &&
    Boolean(process.stdout.isTTY) &&
    env.HARNESS_TUI !== "0" &&
    env.HARNESS_TUI !== "false";

  const classicRenderer = new TerminalRenderer();
  const tuiApp = tuiEnabled
    ? new TuiApp({
        status: {
          model: session.model,
          reasoning: session.reasoningEffort,
          permissionMode: session.permissionMode ?? "ask",
          lastPromptTokens: session.tokenUsage.lastPromptTokens,
          totalTokens: session.tokenUsage.totalTokens,
          contextWindowTokens: config.contextWindowTokens,
          sessionId: session.id,
          gitBranch,
        },
      })
    : undefined;
  const tuiRenderer = tuiApp ? new TuiRenderer(tuiApp) : undefined;
  const uiRenderer: UiRenderer = tuiRenderer ?? classicRenderer;
  const approvalPrompter: ApprovalPrompter = new SerializedApprovalPrompter(
    tuiApp
      ? new TuiApprovalPrompter(tuiApp)
      : new TerminalApprovalPrompter({ nonInteractive: args.nonInteractive }),
    tuiApp
      ? () => tuiApp.renderNow()
      : () => classicRenderer.clearTransient(),
  );

  const deps = {
    llmProvider,
    toolRegistry,
    approvalPrompter,
    sessionStore,
    auditLogger,
    uiRenderer,
    clock,
    idGenerator,
  };

  const runSubagents = (
    tasks: Parameters<typeof orchestrateSubagents>[0],
    getParentSession: Parameters<typeof orchestrateSubagents>[3],
    updateParentSession: Parameters<typeof orchestrateSubagents>[4],
    signal?: AbortSignal,
  ) =>
    orchestrateSubagents(
      tasks,
      0,
      {
        llmProvider,
        baseToolRegistry: toolRegistry,
        approvalPrompter,
        sessionStore,
        auditLogger,
        uiRenderer,
        clock,
        idGenerator,
        contextWindowTokens: config.contextWindowTokens,
        gitBranch,
        projectInstructions,
      },
      getParentSession,
      updateParentSession,
      signal,
    );

  if (args.prompt) {
    return await runOneShot({
      session,
      prompt: args.prompt,
      contextWindowTokens: config.contextWindowTokens,
      maxIterations: config.maxIterations,
      gitBranch,
      projectInstructions,
      renderer: classicRenderer,
      deps,
      runSubagents,
    });
  }

  if (tuiApp && tuiRenderer) {
    await runTui({
      session,
      provider: config.provider,
      contextWindowTokens: config.contextWindowTokens,
      maxIterations: config.maxIterations,
      gitBranch,
      projectInstructions,
      app: tuiApp,
      renderer: tuiRenderer,
      deps,
      runSubagents,
    });
    return 0;
  }

  await runRepl({
    session,
    provider: config.provider,
    contextWindowTokens: config.contextWindowTokens,
    maxIterations: config.maxIterations,
    gitBranch,
    projectInstructions,
    renderer: classicRenderer,
    deps,
    runSubagents,
  });
  return 0;
}

if (import.meta.main) {
  runCli(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error) => {
      const msg = error instanceof Error ? error.message : String(error);
      process.stderr.write(`[error] ${msg}\n`);
      process.exit(1);
    });
}
