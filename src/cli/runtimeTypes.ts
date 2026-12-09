import type { HarnessConfig, ProjectInstructions, Session, SubagentTaskInput, SubagentTaskOutput } from "../core/types.ts";
import type { LlmProvider, UiRenderer } from "../runtime/contracts.ts";
import type { RunAgentTurnDeps } from "../runtime/runAgentTurn.ts";
import type { TuiApp } from "./tui/app.ts";
import type { TuiRenderer } from "./tui/renderer.ts";
import type { TerminalRenderer } from "./terminalRenderer.ts";

export interface RunCliOverrides {
  readonly cwd?: string;
  readonly env?: Record<string, string | undefined>;
  readonly llmProvider?: LlmProvider;
}

export interface CliRuntime {
  readonly config: HarnessConfig;
  readonly session: Session;
  readonly gitBranch?: string;
  readonly projectInstructions?: ProjectInstructions;
  readonly classicRenderer: TerminalRenderer;
  readonly tuiApp?: TuiApp;
  readonly tuiRenderer?: TuiRenderer;
  readonly uiRenderer: UiRenderer;
  readonly deps: RunAgentTurnDeps;
  readonly runSubagents: (
    tasks: readonly SubagentTaskInput[],
    getSession: () => Session,
    updateSession: (updater: (session: Session) => Session) => void,
    signal?: AbortSignal,
  ) => Promise<readonly SubagentTaskOutput[]>;
}

