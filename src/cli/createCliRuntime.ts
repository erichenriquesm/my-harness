import crypto from "node:crypto";
import type { HarnessConfig } from "../core/types.ts";
import { loadConfig } from "../config/loadConfig.ts";
import { createLlmProvider } from "../llm/providerRegistry.ts";
import { openOrCreateSession } from "../runtime/sessionManager.ts";
import { orchestrateSubagents } from "../runtime/subagentOrchestrator.ts";
import { JsonSessionStore } from "../storage/jsonSessionStore.ts";
import { JsonlAuditLogger } from "../storage/jsonlAuditLogger.ts";
import { loadProjectInstructions } from "../storage/projectInstructionsLoader.ts";
import { resolveRepoRoot } from "../storage/repoResolver.ts";
import { detectGitBranch } from "../storage/gitBranchResolver.ts";
import { createToolRegistry } from "./createToolRegistry.ts";
import { createCliUi } from "./createCliUi.ts";
import type { ParsedArgs } from "./arguments.ts";
import type { RunSubagentsInput } from "../runtime/runAgentTurn.ts";
import type { CliRuntime, RunCliOverrides } from "./types/index.ts";

export async function createCliRuntime(args: ParsedArgs, overrides: RunCliOverrides): Promise<CliRuntime> {
  const env = overrides.env ?? process.env;
  const config = await loadHarnessConfig(args, env);
  const clock = { now: () => new Date() };
  const idGenerator = { next: () => crypto.randomUUID() };
  const repoRoot = await resolveRepoRoot(overrides.cwd ?? process.cwd());
  const [gitBranch, projectInstructions] = await Promise.all([
    detectGitBranch(repoRoot), loadProjectInstructions(repoRoot),
  ]);
  const sessionStore = new JsonSessionStore(config.harnessHomeDir);
  const auditLogger = new JsonlAuditLogger({
    harnessHomeDir: config.harnessHomeDir,
    repoRoot,
    secretsToRedact: [config.apiKey],
  });
  const session = await openOrCreateSession({
    repoRoot,
    model: config.model,
    reasoningEffort: config.reasoningEffort,
    permissionMode: config.permissionMode,
    continueLatest: args.continueLatest,
    resumeSessionId: args.resumeSessionId,
  }, { sessionStore, clock, idGenerator });
  const toolRegistry = createToolRegistry({
    commandTimeoutMs: config.commandTimeoutMs,
    auditLogger,
    clock,
  });
  const llmProvider = overrides.llmProvider ?? createConfiguredProvider(config, env, idGenerator);
  const ui = createCliUi({ ...args, session, config, gitBranch, env });
  const deps = { llmProvider, toolRegistry, ...ui, sessionStore, auditLogger, clock, idGenerator };
  const runSubagents = createSubagentRunner({ config, deps, gitBranch, projectInstructions });
  return { config, session, gitBranch, projectInstructions, ...ui, deps, runSubagents };
}

async function loadHarnessConfig(
  args: ParsedArgs,
  env: Record<string, string | undefined>,
): Promise<HarnessConfig> {
  return await loadConfig({
    env,
    harnessHomeDir: env.HARNESS_HOME,
    providerOverride: args.providerOverride,
    modelOverride: args.modelOverride,
    reasoningOverride: args.reasoningOverride,
    permissionModeOverride: args.permissionModeOverride,
  });
}

function createConfiguredProvider(
  config: HarnessConfig,
  env: Record<string, string | undefined>,
  idGenerator: { next: () => string },
) {
  const baseUrls = new Map([
    ["gemini", env.GEMINI_BASE_URL], ["anthropic", env.ANTHROPIC_BASE_URL],
    ["claude", env.ANTHROPIC_BASE_URL], ["openai", env.OPENAI_BASE_URL], ["gpt", env.OPENAI_BASE_URL],
  ]);
  return createLlmProvider({
    provider: config.provider,
    apiKey: config.apiKey,
    baseUrl: baseUrls.get(config.provider),
    idGenerator,
  });
}

function createSubagentRunner(
  input: Pick<CliRuntime, "config" | "deps" | "gitBranch" | "projectInstructions">,
): CliRuntime["runSubagents"] {
  const { config, deps, gitBranch, projectInstructions } = input;
  return (input: RunSubagentsInput) => orchestrateSubagents({
    tasks: input.tasks,
    parentDepth: 0,
    deps: {
      llmProvider: deps.llmProvider,
      baseToolRegistry: deps.toolRegistry,
      approvalPrompter: deps.approvalPrompter,
      sessionStore: deps.sessionStore,
      auditLogger: deps.auditLogger,
      uiRenderer: deps.uiRenderer,
      clock: deps.clock,
      idGenerator: deps.idGenerator,
      contextWindowTokens: config.contextWindowTokens,
      gitBranch,
      projectInstructions,
    },
    getParentSession: input.getSession,
    updateParentSession: input.updateSession,
    signal: input.signal,
  });
}
