import type {
  LlmStreamEvent,
  ProjectInstructions,
  Session,
  SubagentTaskInput,
  SubagentTaskOutput,
} from "../../core/types.ts";
import type {
  ApprovalPrompter,
  AuditLogger,
  Clock,
  IdGenerator,
  LlmProvider,
  SessionStore,
  ToolRegistry,
  UiRenderer,
} from "../contracts.ts";

export interface RunAgentTurnInput {
  readonly session: Session;
  readonly userPrompt: string;
  readonly contextWindowTokens: number;
  readonly maxIterations: number;
  readonly gitBranch?: string;
  readonly projectInstructions?: ProjectInstructions;
  readonly depth?: number;
  readonly maxDepth?: number;
  readonly maxConcurrency?: number;
  readonly systemPromptOverride?: string;
  readonly agentId?: string;
  readonly agentName?: string;
  readonly agentLabel?: string;
  readonly parentAgentId?: string;
  readonly disableSessionPersistence?: boolean;
  readonly runSubagents?: (
    tasks: readonly SubagentTaskInput[],
    getSession: () => Session,
    updateSession: (updater: (session: Session) => Session) => void,
    signal?: AbortSignal,
  ) => Promise<readonly SubagentTaskOutput[]>;
}

export interface RunAgentTurnDeps {
  readonly llmProvider: LlmProvider;
  readonly toolRegistry: ToolRegistry;
  readonly approvalPrompter: ApprovalPrompter;
  readonly sessionStore: SessionStore;
  readonly auditLogger: AuditLogger;
  readonly uiRenderer: UiRenderer;
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
}

export interface RunAgentTurnResult {
  readonly session: Session;
  readonly finalText: string;
  readonly aborted: boolean;
  readonly truncated: boolean;
}

export interface AgentTurnState {
  session: Session;
  finalText: string;
  truncated: boolean;
  readonly sessionApprovedTools: Set<string>;
}

export interface ToolCallRuntimeMeta {
  readonly depth: number;
  readonly maxDepth: number;
  readonly maxConcurrency: number;
  readonly agentId?: string;
  readonly agentName?: string;
  readonly agentLabel?: string;
  readonly parentAgentId?: string;
  readonly getSession: () => Session;
  readonly updateSession: (updater: (session: Session) => Session) => void;
  readonly runSubagents?: (tasks: readonly SubagentTaskInput[]) => Promise<readonly SubagentTaskOutput[]>;
  readonly sessionApprovedTools: Set<string>;
}

export type TurnCompleteEvent = Extract<LlmStreamEvent, { readonly type: "turn_complete" }>;

export interface ToolApprovalResult {
  readonly allowed: boolean;
  readonly decision: "auto_allowed" | "approved" | "denied";
  readonly denialMessage?: string;
}
