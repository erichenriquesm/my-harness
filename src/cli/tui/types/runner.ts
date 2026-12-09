import type { ProjectInstructions, ReasoningEffort, Session, SubagentRun, SubagentTaskOutput } from "../../../core/types.ts";
import type { RunAgentTurnDeps, RunSubagentsInput } from "../../../runtime/runAgentTurn.ts";
import type { TuiApp } from "../app.ts";
import type { TuiRenderer } from "../renderer.ts";

export interface RunTuiOptions {
  readonly session: Session;
  readonly provider?: string;
  readonly saveModel?: (model: string) => Promise<void>;
  readonly saveReasoning?: (reasoningEffort: ReasoningEffort) => Promise<void>;
  readonly contextWindowTokens: number;
  readonly maxIterations: number;
  readonly gitBranch?: string;
  readonly projectInstructions?: ProjectInstructions;
  readonly app: TuiApp;
  readonly renderer: TuiRenderer;
  readonly deps: RunAgentTurnDeps;
  readonly runSubagents?: (input: RunSubagentsInput) => Promise<readonly SubagentTaskOutput[]>;
}

export interface TuiSessionDisplayInput {
  readonly app: TuiApp;
  readonly session: Session;
  readonly contextWindowTokens: number;
  readonly gitBranch?: string;
}

export interface TuiWelcomeInput extends TuiSessionDisplayInput {
  readonly projectInstructions?: ProjectInstructions;
  readonly toolsChars: number;
}

export interface FocusedAgentTurnInput {
  readonly app: TuiApp;
  readonly session: Session;
  readonly agent: SubagentRun;
  readonly userPrompt: string;
  readonly options: RunTuiOptions;
  readonly signal: AbortSignal;
}
