import type { ProjectInstructions, ReasoningEffort, Session, SubagentTaskOutput } from "../../core/types.ts";
import type { RunAgentTurnDeps, RunSubagentsInput } from "../../runtime/runAgentTurn.ts";
import type { TerminalRenderer } from "../terminalRenderer.ts";

export interface ReplOptions {
  readonly session: Session;
  readonly provider?: string;
  readonly saveModel?: (model: string) => Promise<void>;
  readonly saveReasoning?: (reasoningEffort: ReasoningEffort) => Promise<void>;
  readonly contextWindowTokens: number;
  readonly maxIterations: number;
  readonly gitBranch?: string;
  readonly projectInstructions?: ProjectInstructions;
  readonly renderer: TerminalRenderer;
  readonly deps: RunAgentTurnDeps;
  readonly runSubagents?: (input: RunSubagentsInput) => Promise<readonly SubagentTaskOutput[]>;
}

export interface ContextSummaryInput {
  readonly promptTokens: number;
  readonly contextWindowTokens: number;
  readonly estimated?: boolean;
}

export interface ReplWelcomeInput {
  readonly session: Session;
  readonly contextWindowTokens: number;
  readonly gitBranch?: string;
  readonly useColor?: boolean;
  readonly projectInstructions?: ProjectInstructions;
  readonly toolDefinitionsChars?: number;
}

