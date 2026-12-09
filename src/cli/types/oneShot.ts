import type { ProjectInstructions, Session, SubagentTaskOutput } from "../../core/types.ts";
import type { RunAgentTurnDeps, RunSubagentsInput } from "../../runtime/runAgentTurn.ts";
import type { TerminalRenderer } from "../terminalRenderer.ts";

export interface OneShotOptions {
  readonly session: Session;
  readonly prompt: string;
  readonly contextWindowTokens: number;
  readonly maxIterations: number;
  readonly gitBranch?: string;
  readonly projectInstructions?: ProjectInstructions;
  readonly renderer: TerminalRenderer;
  readonly deps: RunAgentTurnDeps;
  readonly runSubagents?: (input: RunSubagentsInput) => Promise<readonly SubagentTaskOutput[]>;
}
