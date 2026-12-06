export type MessageRole = "system" | "user" | "assistant" | "tool";

export type ReasoningEffort = "off" | "low" | "medium" | "high" | "auto";

export type TaskStatus = "pending" | "in_progress" | "completed" | "failed";

export interface TaskPlanItem {
  readonly id: string;
  readonly title: string;
  readonly status: TaskStatus;
}

export interface TaskPlan {
  readonly items: readonly TaskPlanItem[];
}

export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly args: Record<string, unknown>;
}

export interface ToolResult {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly ok: boolean;
  readonly output: string;
  readonly diff?: string;
}

export interface Message {
  readonly id: string;
  readonly role: MessageRole;
  readonly content: string;
  readonly toolCalls?: readonly ToolCall[];
  readonly toolResult?: ToolResult;
  readonly providerMetadata?: Record<string, unknown>;
  readonly createdAt: string;
}

export interface TokenUsage {
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
  readonly lastPromptTokens: number;
}

export type SubagentStatus = "running" | "completed" | "failed" | "aborted";

export interface AgentDefinition {
  readonly name: string;
  readonly description: string;
  readonly systemPrompt: string;
  readonly allowedTools?: readonly string[];
  readonly model?: string;
  readonly reasoningEffort?: ReasoningEffort;
}

export interface SubagentRun {
  readonly id: string;
  readonly agentName: string;
  readonly role: string;
  readonly depth: number;
  readonly status: SubagentStatus;
  readonly model: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly systemPrompt: string;
  readonly allowedTools?: readonly string[];
  readonly messages: readonly Message[];
  readonly tokenUsage: TokenUsage;
  readonly summary?: string;
  readonly error?: string;
  readonly updatedAt: string;
}

export interface SubagentTaskInput {
  readonly agentName?: string;
  readonly role?: string;
  readonly systemPrompt?: string;
  readonly prompt: string;
  readonly allowedTools?: readonly string[];
  readonly model?: string;
  readonly reasoningEffort?: ReasoningEffort;
  readonly resumeSubagentId?: string;
}

export interface SubagentTaskOutput {
  readonly subagentId: string;
  readonly agentName: string;
  readonly status: SubagentStatus;
  readonly summary: string;
  readonly error?: string;
  readonly tokenUsage: TokenUsage;
}

export type PermissionMode = "ask" | "auto-edit" | "autonomous";

export interface Session {
  readonly id: string;
  readonly repoRoot: string;
  readonly model: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly permissionMode?: PermissionMode;
  readonly messages: readonly Message[];
  readonly plan: TaskPlan | null;
  readonly tokenUsage: TokenUsage;
  readonly updatedAt: string;
  readonly agentDefinitions?: readonly AgentDefinition[];
  readonly subagents?: readonly SubagentRun[];
  readonly activeAgentId?: string | null;
}

export interface SessionSummary {
  readonly id: string;
  readonly repoRoot: string;
  readonly model: string;
  readonly messageCount: number;
  readonly updatedAt: string;
}

export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parametersJsonSchema: Record<string, unknown>;
}

export interface ToolExecutionContext {
  readonly repoRoot: string;
  readonly signal?: AbortSignal;
  readonly onPlanUpdated?: (plan: TaskPlan) => void;
  readonly depth?: number;
  readonly maxDepth?: number;
  readonly maxConcurrency?: number;
  readonly getSession?: () => Session;
  readonly updateSession?: (updater: (session: Session) => Session) => void;
  readonly runSubagents?: (tasks: readonly SubagentTaskInput[]) => Promise<readonly SubagentTaskOutput[]>;
}

export type PermissionOutcome = "allow" | "require_confirmation";

export interface PermissionDecision {
  readonly outcome: PermissionOutcome;
  readonly reason?: string;
  readonly commandPreview?: string;
  readonly isDestructive?: boolean;
}

export interface ApprovalRequest {
  readonly toolName: string;
  readonly reason: string;
  readonly commandPreview: string;
  readonly agentLabel?: string;
}

export type AuditEventType =
  | "tool_call"
  | "approval"
  | "llm_turn"
  | "compaction"
  | "error"
  | "subagent_define"
  | "subagent_start"
  | "subagent_end";

export type AuditDecision = "auto_allowed" | "approved" | "denied";

export interface AuditLogEntry {
  readonly timestamp: string;
  readonly sessionId: string;
  readonly eventType: AuditEventType;
  readonly toolName?: string;
  readonly summary: string;
  readonly decision?: AuditDecision;
  readonly ok: boolean;
  readonly durationMs?: number;
  readonly agentId?: string;
  readonly agentName?: string;
  readonly parentAgentId?: string;
}

export interface SkillSummary {
  readonly name: string;
  readonly description: string;
  readonly path: string;
}

export interface ProjectRule {
  readonly name: string;
  readonly content: string;
}

export interface ProjectInstructions {
  readonly agentsMd?: string;
  readonly rules: readonly ProjectRule[];
  readonly skills: readonly SkillSummary[];
}

export interface HarnessConfig {
  readonly provider: string;
  readonly apiKey: string;
  readonly model: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly permissionMode: PermissionMode;
  readonly contextWindowTokens: number;
  readonly commandTimeoutMs: number;
  readonly maxIterations: number;
  readonly harnessHomeDir: string;
}

export interface LlmTurnInput {
  readonly model: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly messages: readonly Message[];
  readonly tools: readonly ToolDefinition[];
  readonly includeThoughts?: boolean;
}

export type LlmFinishReason = "STOP" | "MAX_TOKENS" | "TOOL_CALLS" | "OTHER";

export type LlmStreamEvent =
  | { readonly type: "text_delta"; readonly text: string }
  | { readonly type: "thought_delta"; readonly text: string }
  | {
      readonly type: "retry_wait";
      readonly attempt: number;
      readonly maxAttempts: number;
      readonly delayMs: number;
      readonly reason: string;
    }
  | {
      readonly type: "turn_complete";
      readonly content: string;
      readonly toolCalls: readonly ToolCall[];
      readonly finishReason: LlmFinishReason;
      readonly usage: {
        readonly promptTokens: number;
        readonly completionTokens: number;
        readonly totalTokens: number;
      };
      readonly providerMetadata?: Record<string, unknown>;
      readonly hasIncompleteToolCall?: boolean;
    };
