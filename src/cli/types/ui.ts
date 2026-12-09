import type { HarnessConfig, Session } from "../../core/types.ts";
import type { ApprovalPrompter, UiRenderer } from "../../runtime/contracts.ts";
import type { TerminalRenderer } from "../terminalRenderer.ts";
import type { TuiApp } from "../tui/app.ts";
import type { TuiRenderer } from "../tui/renderer.ts";

export interface CliUiInput {
  readonly session: Session;
  readonly config: HarnessConfig;
  readonly gitBranch?: string;
  readonly noTui: boolean;
  readonly nonInteractive: boolean;
  readonly prompt?: string;
  readonly env: Record<string, string | undefined>;
}

export interface CliUi {
  readonly classicRenderer: TerminalRenderer;
  readonly tuiApp?: TuiApp;
  readonly tuiRenderer?: TuiRenderer;
  readonly uiRenderer: UiRenderer;
  readonly approvalPrompter: ApprovalPrompter;
}
