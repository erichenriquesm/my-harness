import type { Session } from "../../src/core/types.ts";
import type { orchestrateSubagents } from "../../src/runtime/subagentOrchestrator.ts";

export interface TestParentSession {
  current: Session;
}

export interface RunSubagentsTestInput {
  readonly tasks: Parameters<typeof orchestrateSubagents>[0]["tasks"];
  readonly parentDepth: number;
  readonly deps: Parameters<typeof orchestrateSubagents>[0]["deps"];
  readonly parentSession: TestParentSession;
  readonly signal?: AbortSignal;
}
