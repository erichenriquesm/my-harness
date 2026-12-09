import { MaxDepthReachedError } from "../../core/errors.ts";
import type { Session, SubagentRun, SubagentTaskOutput } from "../../core/types.ts";
import { runSingleSubagent } from "./runSingleSubagent.ts";
import {
  DEFAULT_MAX_CONCURRENCY,
  DEFAULT_MAX_DEPTH,
  type OrchestrateSubagentsInput,
  type PersistCompletedRunsInput,
  type RunSubagentBatchInput,
  type SubagentOrchestratorDeps,
} from "./types/index.ts";

export async function orchestrateSubagents(input: OrchestrateSubagentsInput): Promise<readonly SubagentTaskOutput[]> {
  const { tasks, parentDepth, deps, getParentSession, updateParentSession, signal } = input;
  const maxDepth = deps.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxConcurrency = Math.max(1, deps.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY);
  if (parentDepth >= maxDepth) throw new MaxDepthReachedError(maxDepth);
  if (tasks.length === 0) return [];

  const parentSession = getParentSession();
  const runs = await runTasks({
    tasks,
    parentSession,
    nextDepth: parentDepth + 1,
    maxDepth,
    maxConcurrency,
    deps,
    signal,
  });
  persistCompletedRuns({ results: runs, updateParentSession }, deps);
  return runs.map((item) => item.output);
}

async function runTasks(input: RunSubagentBatchInput) {
  const { tasks, parentSession, nextDepth, maxDepth, maxConcurrency, deps, signal } = input;
  const results = new Array<Awaited<ReturnType<typeof runSingleSubagent>>>(tasks.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < tasks.length) {
      const index = cursor++;
      const task = tasks[index];
      if (task) {
        results[index] = await runSingleSubagent({ task, parentSession, nextDepth, maxDepth, signal }, deps);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(maxConcurrency, tasks.length) }, () => worker()));
  return results;
}

function persistCompletedRuns(input: PersistCompletedRunsInput, deps: SubagentOrchestratorDeps): void {
  const { results, updateParentSession } = input;
  updateParentSession((session) => ({
    ...session,
    subagents: mergeSubagentRuns(session.subagents ?? [], results.map((item) => item.run)),
    updatedAt: deps.clock.now().toISOString(),
  }));
}

function mergeSubagentRuns(existing: readonly SubagentRun[], completed: readonly SubagentRun[]): SubagentRun[] {
  const merged = [...existing];
  for (const run of completed) {
    const index = merged.findIndex((item) => item.id === run.id);
    if (index === -1) merged.push(run);
    else merged[index] = run;
  }
  return merged;
}
