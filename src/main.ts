#!/usr/bin/env bun
import crypto from "node:crypto";
import { runOneShot } from "./cli/oneShotRunner.ts";
import { runRepl } from "./cli/replRunner.ts";
import { TerminalApprovalPrompter } from "./cli/terminalApprovalPrompter.ts";
import { TerminalRenderer } from "./cli/terminalRenderer.ts";
import { loadConfig } from "./config/loadConfig.ts";
import { createLlmProvider } from "./llm/providerRegistry.ts";
import type { Clock, IdGenerator, LlmProvider } from "./runtime/contracts.ts";
import { openOrCreateSession } from "./runtime/sessionManager.ts";
import { JsonSessionStore } from "./storage/jsonSessionStore.ts";
import { JsonlAuditLogger } from "./storage/jsonlAuditLogger.ts";
import { loadProjectInstructions } from "./storage/projectInstructionsLoader.ts";
import { resolveRepoRoot } from "./storage/repoResolver.ts";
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
  readonly continueLatest: boolean;
  readonly resumeSessionId?: string;
  readonly providerOverride?: string;
  readonly modelOverride?: string;
  readonly reasoningOverride?: string;
  readonly nonInteractive: boolean;
  readonly help: boolean;
  readonly prompt?: string;
}

function parseCliArgs(argv: readonly string[]): ParsedArgs {
  let continueLatest = false;
  let resumeSessionId: string | undefined;
  let providerOverride: string | undefined;
  let modelOverride: string | undefined;
  let reasoningOverride: string | undefined;
  let nonInteractive = false;
  let help = false;
  const positional: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "--continue" || arg === "-c") {
      continueLatest = true;
      continue;
    }
    if (arg === "--non-interactive") {
      nonInteractive = true;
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
    if (arg === "--reasoning" && argv[i + 1]) {
      reasoningOverride = argv[++i];
      continue;
    }
    positional.push(arg);
  }

  return {
    continueLatest,
    resumeSessionId,
    providerOverride,
    modelOverride,
    reasoningOverride,
    nonInteractive,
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
        "",
        "Options:",
        "  --continue, -c       Resume latest session for current repository",
        "  --resume <id>        Resume specific session by ID",
        "  --provider <name>    LLM provider adapter (default: gemini)",
        "  --model <id>         Override configured model ID",
        "  --reasoning <level>  Set reasoning (off | low | medium | high | auto)",
        "  --non-interactive    Auto-deny sensitive commands without prompting",
        "  --help, -h           Show help",
        "",
      ].join("\n"),
    );
    return 0;
  }

  const env = overrides.env ?? process.env;
  const config = await loadConfig({
    env,
    harnessHomeDir: env.HARNESS_HOME,
    providerOverride: args.providerOverride,
    modelOverride: args.modelOverride,
    reasoningOverride: args.reasoningOverride,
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
      continueLatest: args.continueLatest,
      resumeSessionId: args.resumeSessionId,
    },
    { sessionStore, clock, idGenerator },
  );

  const toolRegistry = new DefaultToolRegistry([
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

  const renderer = new TerminalRenderer();
  const approvalPrompter = new TerminalApprovalPrompter({ nonInteractive: args.nonInteractive });

  const deps = {
    llmProvider,
    toolRegistry,
    approvalPrompter,
    sessionStore,
    auditLogger,
    uiRenderer: renderer,
    clock,
    idGenerator,
  };

  if (args.prompt) {
    return await runOneShot({
      session,
      prompt: args.prompt,
      contextWindowTokens: config.contextWindowTokens,
      maxIterations: config.maxIterations,
      gitBranch,
      projectInstructions,
      renderer,
      deps,
    });
  }

  await runRepl({
    session,
    contextWindowTokens: config.contextWindowTokens,
    maxIterations: config.maxIterations,
    gitBranch,
    projectInstructions,
    renderer,
    deps,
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
