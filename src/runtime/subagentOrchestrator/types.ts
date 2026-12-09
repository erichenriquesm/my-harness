import type {
  ProjectInstructions,
  TokenUsage,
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
