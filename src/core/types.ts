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

export interface Session {
  readonly id: string;
  readonly repoRoot: string;
  readonly model: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly messages: readonly Message[];
  readonly plan: TaskPlan | null;
  readonly tokenUsage: TokenUsage;
  readonly updatedAt: string;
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
}

export type PermissionOutcome = "allow" | "require_confirmation";

export interface PermissionDecision {
  readonly outcome: PermissionOutcome;
  readonly reason?: string;
  readonly commandPreview?: string;
}

export interface ApprovalRequest {
  readonly toolName: string;
  readonly reason: string;
  readonly commandPreview: string;
}

export type AuditEventType = "tool_call" | "approval" | "llm_turn" | "compaction" | "error";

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
