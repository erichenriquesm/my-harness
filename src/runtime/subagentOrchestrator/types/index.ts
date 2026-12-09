import type {
  AgentDefinition,
  ProjectInstructions,
  Session,
  SubagentRun,
  SubagentTaskInput,
  TokenUsage,
} from "../../../core/types.ts";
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
import type { RunAgentTurnResult } from "../../runAgentTurn.ts";
import type { ScopedToolRegistry } from "../../../tools/scopedToolRegistry.ts";

export const DEFAULT_SUBAGENT_MAX_ITERATIONS = 15;
export const DEFAULT_MAX_DEPTH = 1;
export const DEFAULT_MAX_CONCURRENCY = 3;

export const ZERO_USAGE: TokenUsage = {
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  lastPromptTokens: 0,
};

export interface SubagentOrchestratorDeps {
  readonly llmProvider: LlmProvider;
  readonly baseToolRegistry: ToolRegistry;
  readonly approvalPrompter: ApprovalPrompter;
  readonly sessionStore: SessionStore;
  readonly auditLogger: AuditLogger;
  readonly uiRenderer: UiRenderer;
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
  readonly contextWindowTokens: number;
  readonly gitBranch?: string;
  readonly projectInstructions?: ProjectInstructions;
  readonly maxDepth?: number;
  readonly maxConcurrency?: number;
  readonly subagentMaxIterations?: number;
}

export interface OrchestrateSubagentsInput {
  readonly tasks: readonly SubagentTaskInput[];
  readonly parentDepth: number;
  readonly deps: SubagentOrchestratorDeps;
  readonly getParentSession: () => Session;
  readonly updateParentSession: (updater: (session: Session) => Session) => void;
  readonly signal?: AbortSignal;
}

export interface RunSingleSubagentInput {
  readonly task: SubagentTaskInput;
  readonly parentSession: Session;
  readonly nextDepth: number;
  readonly maxDepth: number;
  readonly signal?: AbortSignal;
}

export interface RunSubagentBatchInput {
  readonly tasks: OrchestrateSubagentsInput["tasks"];
  readonly parentSession: Session;
  readonly nextDepth: number;
  readonly maxDepth: number;
  readonly maxConcurrency: number;
  readonly deps: SubagentOrchestratorDeps;
  readonly signal?: AbortSignal;
}

export interface PersistCompletedRunsInput {
  readonly results: readonly { readonly run: SubagentRun }[];
  readonly updateParentSession: (updater: (session: Session) => Session) => void;
}

export interface SubagentStartNotification {
  readonly run: SubagentRun;
  readonly session: Session;
}

export interface SubagentEndNotification extends SubagentStartNotification {
  readonly durationMs: number;
}

export interface ExecuteSubagentInput extends RunSingleSubagentInput {
  readonly initialRun: SubagentRun;
}

export interface RunSubagentTurnInput extends Pick<ExecuteSubagentInput, "task" | "initialRun" | "nextDepth" | "maxDepth" | "signal"> {
  readonly session: Session;
}

export interface CreateSubagentTurnDependenciesInput {
  readonly run: SubagentRun;
  readonly toolRegistry: ScopedToolRegistry;
  readonly deps: SubagentOrchestratorDeps;
}

export interface CompletedSubagentResultInput {
  readonly initialRun: SubagentRun;
  readonly turn: RunAgentTurnResult;
}

export interface FailedSubagentResultInput {
  readonly initialRun: SubagentRun;
  readonly error: unknown;
  readonly signal?: AbortSignal;
}

export interface ResolvedSubagent {
  readonly run: SubagentRun;
  readonly error?: string;
}

export interface ResolveTaskConfigInput {
  readonly task: SubagentTaskInput;
  readonly parentSession: Session;
  readonly nextDepth: number;
}

export interface ResolveRunInput {
  readonly task: SubagentTaskInput;
  readonly session: Session;
  readonly depth: number;
}

export interface FailedRunInput extends ResolveRunInput {
  readonly id: string;
  readonly error: string;
}

export interface CreateRunInput {
  readonly task: SubagentTaskInput;
  readonly session: Session;
  readonly definition: AgentDefinition | undefined;
  readonly depth: number;
}

export interface BuildSubagentPromptInput {
  readonly basePrompt: string;
  readonly repoRoot: string;
  readonly role: string;
}

export interface SubagentUiBridgeInput {
  readonly subagentId: string;
  readonly agentName: string;
  readonly parentRenderer: UiRenderer;
}
