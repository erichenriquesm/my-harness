import type {
  ApprovalRequest,
  AuditLogEntry,
  LlmStreamEvent,
  LlmTurnInput,
  Session,
  SessionSummary,
  TaskPlan,
  ToolDefinition,
  ToolExecutionContext,
  ToolResult,
} from "../core/types.ts";

export interface LlmProvider {
  streamTurn(input: LlmTurnInput, signal?: AbortSignal): AsyncIterable<LlmStreamEvent>;
}

export interface ToolExecutor {
  readonly definition: ToolDefinition;
  execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult>;
}

export interface ToolRegistry {
  getDefinitions(): readonly ToolDefinition[];
  get(name: string): ToolExecutor | undefined;
}

export interface ApprovalPrompter {
  requestApproval(request: ApprovalRequest): Promise<"approve" | "approve_session" | "deny">;
}

export interface SessionStore {
  save(session: Session): Promise<void>;
  findById(repoRoot: string, sessionId: string): Promise<Session | null>;
  findLatest(repoRoot: string): Promise<Session | null>;
  listByRepo(repoRoot: string): Promise<readonly SessionSummary[]>;
}

export interface AuditLogger {
  log(entry: AuditLogEntry): Promise<void>;
}

export interface UiRenderer {
  onThinkingStart?(): void;
  onRetry?(attempt: number, maxAttempts: number, delayMs: number, reason: string): void;
  onThoughtDelta?(text: string): void;
  onTextDelta(text: string): void;
  onToolStart?(toolName: string, args: Record<string, unknown>): void;
  onToolResult?(result: ToolResult): void;
  onPlanUpdated?(plan: TaskPlan): void;
  onWarning?(message: string): void;
  onSubagentStart?(subagentId: string, agentName: string, role: string): void;
  onSubagentProgress?(subagentId: string, agentName: string, message: string): void;
  onSubagentEnd?(subagentId: string, agentName: string, status: string, durationMs: number): void;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(): string;
}
