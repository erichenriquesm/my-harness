import { runAgentTurn } from "../runtime/runAgentTurn.ts";
import type { OneShotOptions } from "./types/index.ts";

export type { OneShotOptions } from "./types/index.ts";

export async function runOneShot(options: OneShotOptions): Promise<number> {
  const controller = new AbortController();
  const onSigint = () => controller.abort();
  process.on("SIGINT", onSigint);

  try {
    const result = await runAgentTurn(
      {
        session: options.session,
        userPrompt: options.prompt,
        contextWindowTokens: options.contextWindowTokens,
        maxIterations: options.maxIterations,
        gitBranch: options.gitBranch,
        projectInstructions: options.projectInstructions,
        runSubagents: options.runSubagents,
      },
      options.deps,
      controller.signal,
    );
    options.renderer.finishTurn();
    return result.aborted ? 130 : 0;
  } catch (error) {
    options.renderer.clearTransient();
    const msg = error instanceof Error ? error.message : String(error);
    process.stderr.write(`[error] ${msg}\n`);
    return 1;
  } finally {
    options.renderer.clearTransient();
    process.off("SIGINT", onSigint);
  }
}
