import { runOneShot } from "./oneShotRunner.ts";
import { runRepl } from "./replRunner.ts";
import { runTui } from "./tui/runner.ts";
import { runConfigCommand } from "./configCommand.ts";
import { parseCliArgs, writeCliHelp } from "./arguments.ts";
import { createCliRuntime } from "./createCliRuntime.ts";
import { saveUserConfig } from "../config/userConfigStore.ts";
import type { RunCliOverrides } from "./types/index.ts";

export async function runCli(argv: readonly string[], overrides: RunCliOverrides = {}): Promise<number> {
  const args = parseCliArgs(argv);
  if (args.help) {
    writeCliHelp();
    return 0;
  }

  const env = overrides.env ?? process.env;
  if (args.subcommand === "config") return await runConfigCommand(args, env);
  const runtime = await createCliRuntime(args, overrides);
  if (args.prompt) return await runOneShotTurn(args.prompt, runtime);
  if (runtime.tuiApp && runtime.tuiRenderer) {
    await runTuiSession(runtime);
    return 0;
  }
  await runReplSession(runtime);
  return 0;
}

function runOneShotTurn(prompt: string, runtime: Awaited<ReturnType<typeof createCliRuntime>>): Promise<number> {
  return runOneShot({
    session: runtime.session,
    prompt,
    contextWindowTokens: runtime.config.contextWindowTokens,
    maxIterations: runtime.config.maxIterations,
    gitBranch: runtime.gitBranch,
    projectInstructions: runtime.projectInstructions,
    renderer: runtime.classicRenderer,
    deps: runtime.deps,
    runSubagents: runtime.runSubagents,
  });
}

function runTuiSession(runtime: Awaited<ReturnType<typeof createCliRuntime>>): Promise<void> {
  return runTui({
    session: runtime.session,
    provider: runtime.config.provider,
    saveModel: (model) => saveUserConfig({ model }, runtime.config.harnessHomeDir).then(() => undefined),
    saveReasoning: (reasoningEffort) => saveUserConfig({ reasoningEffort }, runtime.config.harnessHomeDir).then(() => undefined),
    contextWindowTokens: runtime.config.contextWindowTokens,
    maxIterations: runtime.config.maxIterations,
    gitBranch: runtime.gitBranch,
    projectInstructions: runtime.projectInstructions,
    app: runtime.tuiApp!,
    renderer: runtime.tuiRenderer!,
    deps: runtime.deps,
    runSubagents: runtime.runSubagents,
  });
}

function runReplSession(runtime: Awaited<ReturnType<typeof createCliRuntime>>): Promise<void> {
  return runRepl({
    session: runtime.session,
    provider: runtime.config.provider,
    saveModel: (model) => saveUserConfig({ model }, runtime.config.harnessHomeDir).then(() => undefined),
    saveReasoning: (reasoningEffort) => saveUserConfig({ reasoningEffort }, runtime.config.harnessHomeDir).then(() => undefined),
    contextWindowTokens: runtime.config.contextWindowTokens,
    maxIterations: runtime.config.maxIterations,
    gitBranch: runtime.gitBranch,
    projectInstructions: runtime.projectInstructions,
    renderer: runtime.classicRenderer,
    deps: runtime.deps,
    runSubagents: runtime.runSubagents,
  });
}
