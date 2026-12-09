import { MaxDepthReachedError } from "../../core/errors.ts";
import type { Session, SubagentRun, SubagentTaskInput, SubagentTaskOutput } from "../../core/types.ts";
import { runSingleSubagent } from "./runSingleSubagent.ts";
import {
  DEFAULT_MAX_CONCURRENCY,
  DEFAULT_MAX_DEPTH,
  type SubagentOrchestratorDeps,
} from "./types.ts";

export async function orchestrateSubagents(
  tasks: readonly SubagentTaskInput[],
  parentDepth: number,
  deps: SubagentOrchestratorDeps,
  getParentSession: () => Session,
  updateParentSession: (updater: (session: Session) => Session) => void,
  signal?: AbortSignal,
): Promise<readonly SubagentTaskOutput[]> {
  const maxDepth = deps.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxConcurrency = Math.max(1, deps.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY);
  if (parentDepth >= maxDepth) throw new MaxDepthReachedError(maxDepth);
  if (tasks.length === 0) return [];

  const parentSession = getParentSession();
  const runs = await runTasks(tasks, parentSession, parentDepth + 1, maxDepth, maxConcurrency, deps, signal);
  persistCompletedRuns(runs, updateParentSession, deps);
  return runs.map((item) => item.output);
}

async function runTasks(
  tasks: readonly SubagentTaskInput[],
  parentSession: Session,
  nextDepth: number,
  maxDepth: number,
  maxConcurrency: number,
  deps: SubagentOrchestratorDeps,
  signal?: AbortSignal,
) {
  const results = new Array<Awaited<ReturnType<typeof runSingleSubagent>>>(tasks.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < tasks.length) {
      const index = cursor++;
      const task = tasks[index];
      if (task) results[index] = await runSingleSubagent(task, parentSession, nextDepth, maxDepth, deps, signal);
    }
  };
  await Promise.all(Array.from({ length: Math.min(maxConcurrency, tasks.length) }, () => worker()));
  return results;
}

function persistCompletedRuns(
  results: readonly { readonly run: SubagentRun }[],
  updateParentSession: (updater: (session: Session) => Session) => void,
  deps: SubagentOrchestratorDeps,
): void {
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
