import type { HarnessConfig, Session } from "../core/types.ts";
import type { ApprovalPrompter, UiRenderer } from "../runtime/contracts.ts";
import { SerializedApprovalPrompter } from "../runtime/serializedApprovalPrompter.ts";
import { TerminalApprovalPrompter } from "./terminalApprovalPrompter.ts";
import { TerminalRenderer } from "./terminalRenderer.ts";
import { TuiApp } from "./tui/app.ts";
import { TuiApprovalPrompter } from "./tui/approval.ts";
import { TuiRenderer } from "./tui/renderer.ts";

interface CliUiInput {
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

export function createCliUi(input: CliUiInput): CliUi {
  const classicRenderer = new TerminalRenderer();
  const tuiApp = isTuiEnabled(input) ? createTuiApp(input) : undefined;
  const tuiRenderer = tuiApp ? new TuiRenderer(tuiApp) : undefined;
  const uiRenderer = tuiRenderer ?? classicRenderer;
  const approvalPrompter = createApprovalPrompter(tuiApp, classicRenderer, input.nonInteractive);
  return { classicRenderer, tuiApp, tuiRenderer, uiRenderer, approvalPrompter };
}

function isTuiEnabled(input: CliUiInput): boolean {
  return !input.prompt && !input.noTui && Boolean(process.stdin.isTTY) && Boolean(process.stdout.isTTY)
    && input.env.HARNESS_TUI !== "0" && input.env.HARNESS_TUI !== "false";
}

function createTuiApp(input: CliUiInput): TuiApp {
  const { session, config, gitBranch } = input;
  return new TuiApp({
    status: {
      model: session.model,
      reasoning: session.reasoningEffort,
      permissionMode: session.permissionMode ?? "ask",
      lastPromptTokens: session.tokenUsage.lastPromptTokens,
      totalTokens: session.tokenUsage.totalTokens,
      contextWindowTokens: config.contextWindowTokens,
      sessionId: session.id,
      gitBranch,
    },
  });
}

function createApprovalPrompter(
  tuiApp: TuiApp | undefined,
  classicRenderer: TerminalRenderer,
  nonInteractive: boolean,
): ApprovalPrompter {
  const prompt = tuiApp ? new TuiApprovalPrompter(tuiApp) : new TerminalApprovalPrompter({ nonInteractive });
  const render = tuiApp ? () => tuiApp.renderNow() : () => classicRenderer.clearTransient();
  return new SerializedApprovalPrompter(prompt, render);
}
