import type {
  LlmStreamEvent,
  Message,
  ProjectInstructions,
  Session,
  SubagentTaskInput,
  SubagentTaskOutput,
  TaskPlan,
  ToolCall,
  ToolResult,
} from "../../../core/types.ts";
import type { PermissionDecision } from "../../../core/types.ts";
import type { ContextLengthExceededError } from "../../../core/errors.ts";
import type {
  ApprovalPrompter,
  AuditLogger,
  Clock,
  IdGenerator,
  LlmProvider,
  SessionStore,
  ToolRegistry,
  UiRenderer,
} from "../../contracts.ts";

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
  readonly runSubagents?: (input: RunSubagentsInput) => Promise<readonly SubagentTaskOutput[]>;
}

export interface RunSubagentsInput {
  readonly tasks: readonly SubagentTaskInput[];
  readonly getSession: () => Session;
  readonly updateSession: (updater: (session: Session) => Session) => void;
  readonly signal?: AbortSignal;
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

export type ModelTurnOutcome = "retry" | "finish" | "execute_tools";
export type ToolExecutor = NonNullable<ReturnType<RunAgentTurnDeps["toolRegistry"]["get"]>>;

export interface RequestAgentTurnInput {
  readonly state: AgentTurnState;
  readonly input: RunAgentTurnInput;
  readonly signal?: AbortSignal;
}

export interface RunAgentTurnIterationInput {
  readonly state: AgentTurnState;
  readonly input: RunAgentTurnInput;
  readonly deps: RunAgentTurnDeps;
  readonly signal?: AbortSignal;
}

export interface ExecuteTurnToolsInput extends RunAgentTurnIterationInput {
  readonly calls: readonly ToolCall[];
}

export interface FinishAgentTurnInput extends Omit<RequestAgentTurnInput, "signal"> {
  readonly aborted: boolean;
}

export type SaveAgentTurnInput = Pick<RequestAgentTurnInput, "state" | "input">;

export interface RefreshSystemMessageInput {
  readonly messages: readonly Message[];
  readonly session: Session;
  readonly input: RunAgentTurnInput;
}

export interface ApproveToolCallInput {
  readonly call: ToolCall;
  readonly session: Session;
  readonly deps: RunAgentTurnDeps;
  readonly meta: ToolCallRuntimeMeta;
}

export interface RequestApprovalInput extends ApproveToolCallInput {
  readonly permission: PermissionDecision;
}

export interface DenyToolCallInput extends RequestApprovalInput {
  readonly preview: string;
  readonly reason: string;
}

export interface LogApprovalInput extends ApproveToolCallInput {
  readonly preview: string;
  readonly decision: "approved" | "denied";
  readonly ok: boolean;
}

export interface ExecuteRequestedToolsInput {
  readonly calls: readonly ToolCall[];
  readonly state: AgentTurnState;
  readonly input: RunAgentTurnInput;
  readonly deps: RunAgentTurnDeps;
  readonly signal?: AbortSignal;
}

export interface CreateRuntimeMetaInput {
  readonly state: AgentTurnState;
  readonly input: RunAgentTurnInput;
  readonly signal?: AbortSignal;
}

export interface UpdatePlanInput extends Pick<CreateRuntimeMetaInput, "state" | "input"> {
  readonly plan: TaskPlan;
}

export interface CreateToolMessageInput {
  readonly content: string;
  readonly toolResult: Message["toolResult"];
}

export interface ExecuteToolCallInput {
  readonly call: ToolCall;
  readonly session: Session;
  readonly deps: RunAgentTurnDeps;
  readonly meta: ToolCallRuntimeMeta;
  readonly onPlanUpdated: (plan: TaskPlan) => void;
  readonly signal?: AbortSignal;
}

export interface RunExecutorInput extends Omit<ExecuteToolCallInput, "deps"> {
  readonly executor: ToolExecutor;
}

export interface LogToolResultInput {
  readonly call: ToolCall;
  readonly session: Session;
  readonly deps: RunAgentTurnDeps;
  readonly meta: ToolCallRuntimeMeta;
  readonly decision: ToolApprovalResult["decision"];
  readonly result: ToolResult;
  readonly startedAt: number;
}

export interface RequestModelTurnInput {
  readonly session: Session;
  readonly turnInput: RunAgentTurnInput;
  readonly signal?: AbortSignal;
}

export interface RetryCompactedContextInput extends RequestModelTurnInput {
  readonly originalError: ContextLengthExceededError;
}

export interface StreamModelTurnInput {
  readonly session: Session;
  readonly signal?: AbortSignal;
}

export interface CompactTurnContextInput {
  readonly session: Session;
  readonly turnInput: RunAgentTurnInput;
  readonly signal?: AbortSignal;
}
