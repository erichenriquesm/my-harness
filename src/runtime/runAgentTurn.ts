import {
  ContextLengthExceededError,
  MaxIterationsReachedError,
} from "../core/errors.ts";
import { evaluatePermission } from "../core/permissionPolicy.ts";
import { buildSystemPrompt } from "../core/systemPrompt.ts";
import type {
  AuditDecision,
  LlmStreamEvent,
  Message,
  ProjectInstructions,
  Session,
  SubagentTaskInput,
  SubagentTaskOutput,
  TaskPlan,
  ToolCall,
  ToolResult,
} from "../core/types.ts";
import { compactContext } from "./compactContext.ts";
import type {
  ApprovalPrompter,
  AuditLogger,
  Clock,
  IdGenerator,
  LlmProvider,
  SessionStore,
  ToolRegistry,
  UiRenderer,
} from "./contracts.ts";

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

type TurnCompleteEvent = Extract<LlmStreamEvent, { readonly type: "turn_complete" }>;

function ensureSystemMessage(
  messages: readonly Message[],
  session: Session,
  deps: RunAgentTurnDeps,
  gitBranch?: string,
  projectInstructions?: ProjectInstructions,
  systemPromptOverride?: string,
): Message[] {
  const systemContent =
    systemPromptOverride ??
    buildSystemPrompt({
      repoRoot: session.repoRoot,
      plan: session.plan,
      gitBranch,
      permissionMode: session.permissionMode,
      projectInstructions,
    });
  const first = messages[0];
  if (first && first.role === "system") {
    return [{ ...first, content: systemContent }, ...messages.slice(1)];
  }
  const sysMsg: Message = {
    id: deps.idGenerator.next(),
    role: "system",
    content: systemContent,
    createdAt: deps.clock.now().toISOString(),
  };
  return [sysMsg, ...messages];
}

async function streamModelTurn(
  session: Session,
  messages: readonly Message[],
  deps: RunAgentTurnDeps,
  signal?: AbortSignal,
): Promise<TurnCompleteEvent> {
  deps.uiRenderer.onThinkingStart?.();
  let completed: TurnCompleteEvent | null = null;

  for await (const event of deps.llmProvider.streamTurn(
    {
      model: session.model,
      reasoningEffort: session.reasoningEffort,
      messages,
      tools: deps.toolRegistry.getDefinitions(),
      includeThoughts: session.reasoningEffort !== "off",
    },
    signal,
  )) {
    if (event.type === "retry_wait") {
      deps.uiRenderer.onRetry?.(event.attempt, event.maxAttempts, event.delayMs, event.reason);
      continue;
    }
    if (event.type === "thought_delta") {
      deps.uiRenderer.onThoughtDelta?.(event.text);
      continue;
    }
    if (event.type === "text_delta") {
      deps.uiRenderer.onTextDelta(event.text);
      continue;
    }
    completed = event;
  }

  if (!completed) {
    throw new Error("LLM stream ended without a turn_complete event.");
  }

  return completed;
}

interface ToolCallRuntimeMeta {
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

async function executeSingleToolCall(
  call: ToolCall,
  session: Session,
  deps: RunAgentTurnDeps,
  onPlanUpdated: (plan: TaskPlan) => void,
  meta: ToolCallRuntimeMeta,
  signal?: AbortSignal,
): Promise<ToolResult> {
  const startedAt = deps.clock.now().getTime();
  const mode = session.permissionMode ?? "ask";
  const permission = evaluatePermission(call.name, call.args, session.repoRoot, mode);
  let decision: AuditDecision = "auto_allowed";

  const alreadyApprovedForSession =
    !permission.isDestructive && meta.sessionApprovedTools.has(call.name);

  if (permission.outcome === "require_confirmation" && !alreadyApprovedForSession) {
    const reason = permission.reason ?? "Sensitive operation requires approval";
    const preview = permission.commandPreview ?? call.name;
    const response = await deps.approvalPrompter.requestApproval({
      toolName: call.name,
      reason,
      commandPreview: preview,
      agentLabel: meta.agentLabel,
    });

    if (response === "deny") {
      decision = "denied";
      await deps.auditLogger.log({
        timestamp: deps.clock.now().toISOString(),
        sessionId: session.id,
        eventType: "approval",
        toolName: call.name,
        summary: preview,
        decision,
        ok: false,
        agentId: meta.agentId,
        agentName: meta.agentName,
        parentAgentId: meta.parentAgentId,
      });
      return {
        toolCallId: call.id,
        toolName: call.name,
        ok: false,
        output: `PERMISSION_DENIED: User denied "${preview}" (${reason}).`,
      };
    }

    if (response === "approve_session" && !permission.isDestructive) {
      meta.sessionApprovedTools.add(call.name);
    }

    decision = "approved";
    await deps.auditLogger.log({
      timestamp: deps.clock.now().toISOString(),
      sessionId: session.id,
      eventType: "approval",
      toolName: call.name,
      summary: preview,
      decision,
      ok: true,
      agentId: meta.agentId,
      agentName: meta.agentName,
      parentAgentId: meta.parentAgentId,
    });
  }

  const executor = deps.toolRegistry.get(call.name);
  if (!executor) {
    return {
      toolCallId: call.id,
      toolName: call.name,
      ok: false,
      output: `Unknown tool: ${call.name}`,
    };
  }

  deps.uiRenderer.onToolStart?.(call.name, call.args);

  let result: ToolResult;
  try {
    result = await executor.execute(call.args, {
      repoRoot: session.repoRoot,
      signal,
      onPlanUpdated,
      depth: meta.depth,
      maxDepth: meta.maxDepth,
      maxConcurrency: meta.maxConcurrency,
      getSession: meta.getSession,
      updateSession: meta.updateSession,
      runSubagents: meta.runSubagents,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    result = {
      toolCallId: call.id,
      toolName: call.name,
      ok: false,
      output: `Tool execution error: ${message}`,
    };
  }

  const durationMs = Math.max(0, deps.clock.now().getTime() - startedAt);
  await deps.auditLogger.log({
    timestamp: deps.clock.now().toISOString(),
    sessionId: session.id,
    eventType: "tool_call",
    toolName: call.name,
    summary: result.ok ? `${call.name} succeeded` : `${call.name} failed: ${result.output.slice(0, 120)}`,
    decision,
    ok: result.ok,
    durationMs,
    agentId: meta.agentId,
    agentName: meta.agentName,
    parentAgentId: meta.parentAgentId,
  });

  deps.uiRenderer.onToolResult?.(result);
  return result;
}

export async function runAgentTurn(
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
  signal?: AbortSignal,
): Promise<RunAgentTurnResult> {
  const userMsg: Message = {
    id: deps.idGenerator.next(),
    role: "user",
    content: input.userPrompt,
    createdAt: deps.clock.now().toISOString(),
  };

  const saveIfEnabled = async (sessionToSave: Session) => {
    if (!input.disableSessionPersistence) {
      await deps.sessionStore.save(sessionToSave);
    }
  };

  let currentSession: Session = {
    ...input.session,
    messages: ensureSystemMessage(
      [...input.session.messages, userMsg],
      input.session,
      deps,
      input.gitBranch,
      input.projectInstructions,
      input.systemPromptOverride,
    ),
    updatedAt: deps.clock.now().toISOString(),
  };

  let lastText = "";
  let truncated = false;
  const sessionApprovedTools = new Set<string>();

  for (let iteration = 0; iteration < input.maxIterations; iteration++) {
    if (signal?.aborted) {
      await saveIfEnabled(currentSession);
      return { session: currentSession, finalText: lastText, aborted: true, truncated };
    }

    const compacted = await compactContext(
      {
        messages: currentSession.messages,
        plan: currentSession.plan,
        model: currentSession.model,
        reasoningEffort: currentSession.reasoningEffort,
        lastPromptTokens: currentSession.tokenUsage.lastPromptTokens,
        contextWindowTokens: input.contextWindowTokens,
      },
      deps,
      signal,
    );

    if (compacted.compacted) {
      currentSession = { ...currentSession, messages: compacted.messages };
      await deps.auditLogger.log({
        timestamp: deps.clock.now().toISOString(),
        sessionId: currentSession.id,
        eventType: "compaction",
        summary: "Context compacted automatically at >= 80% window",
        ok: true,
      });
    }

    let turn: TurnCompleteEvent;
    try {
      turn = await streamModelTurn(currentSession, currentSession.messages, deps, signal);
    } catch (error) {
      if (signal?.aborted) {
        await saveIfEnabled(currentSession);
        return { session: currentSession, finalText: lastText, aborted: true, truncated };
      }

      if (!(error instanceof ContextLengthExceededError)) {
        await saveIfEnabled(currentSession);
        throw error;
      }

      const reactive = await compactContext(
        {
          messages: currentSession.messages,
          plan: currentSession.plan,
          model: currentSession.model,
          reasoningEffort: currentSession.reasoningEffort,
          lastPromptTokens: currentSession.tokenUsage.lastPromptTokens,
          contextWindowTokens: input.contextWindowTokens,
          force: true,
        },
        deps,
        signal,
      );
      if (!reactive.compacted) {
        await saveIfEnabled(currentSession);
        throw error;
      }
      currentSession = { ...currentSession, messages: reactive.messages };
      turn = await streamModelTurn(currentSession, currentSession.messages, deps, signal);
    }

    currentSession = {
      ...currentSession,
      tokenUsage: {
        promptTokens: currentSession.tokenUsage.promptTokens + turn.usage.promptTokens,
        completionTokens: currentSession.tokenUsage.completionTokens + turn.usage.completionTokens,
        totalTokens: currentSession.tokenUsage.totalTokens + turn.usage.totalTokens,
        lastPromptTokens: turn.usage.promptTokens,
      },
      updatedAt: deps.clock.now().toISOString(),
    };

    lastText = turn.content;

    if (turn.finishReason === "MAX_TOKENS" && turn.hasIncompleteToolCall) {
      deps.uiRenderer.onWarning?.("Model output truncated mid-tool-call (MAX_TOKENS); requesting smaller step.");
      const retryPrompt: Message = {
        id: deps.idGenerator.next(),
        role: "user",
        content: "Your previous tool call was truncated due to output token limits. Please respond in smaller steps.",
        createdAt: deps.clock.now().toISOString(),
      };
      currentSession = {
        ...currentSession,
        messages: [...currentSession.messages, retryPrompt],
      };
      continue;
    }

    const assistantMsg: Message = {
      id: deps.idGenerator.next(),
      role: "assistant",
      content: turn.content,
      toolCalls: turn.toolCalls.length > 0 ? turn.toolCalls : undefined,
      providerMetadata: turn.providerMetadata,
      createdAt: deps.clock.now().toISOString(),
    };

    currentSession = {
      ...currentSession,
      messages: [...currentSession.messages, assistantMsg],
    };

    if (turn.toolCalls.length === 0) {
      if (turn.finishReason === "MAX_TOKENS") {
        truncated = true;
        deps.uiRenderer.onWarning?.("Response truncated due to MAX_TOKENS. Ask to continue if needed.");
      }
      await saveIfEnabled(currentSession);
      return { session: currentSession, finalText: lastText, aborted: false, truncated };
    }

    const toolMessages: Message[] = [];
    for (const call of turn.toolCalls) {
      if (signal?.aborted) {
        await saveIfEnabled(currentSession);
        return { session: currentSession, finalText: lastText, aborted: true, truncated };
      }

      const result = await executeSingleToolCall(
        call,
        currentSession,
        deps,
        (updatedPlan) => {
          currentSession = {
            ...currentSession,
            plan: updatedPlan,
            messages: ensureSystemMessage(
              currentSession.messages,
              { ...currentSession, plan: updatedPlan },
              deps,
              input.gitBranch,
              input.projectInstructions,
              input.systemPromptOverride,
            ),
          };
          deps.uiRenderer.onPlanUpdated?.(updatedPlan);
        },
        {
          depth: input.depth ?? 0,
          maxDepth: input.maxDepth ?? 1,
          maxConcurrency: input.maxConcurrency ?? 3,
          agentId: input.agentId,
          agentName: input.agentName,
          agentLabel: input.agentLabel,
          parentAgentId: input.parentAgentId,
          getSession: () => currentSession,
          updateSession: (updater) => {
            currentSession = updater(currentSession);
          },
          runSubagents: input.runSubagents
            ? (tasks) =>
                input.runSubagents!(
                  tasks,
                  () => currentSession,
                  (updater) => {
                    currentSession = updater(currentSession);
                  },
                  signal,
                )
            : undefined,
          sessionApprovedTools,
        },
        signal,
      );

      toolMessages.push({
        id: deps.idGenerator.next(),
        role: "tool",
        content: result.output,
        toolResult: result,
        createdAt: deps.clock.now().toISOString(),
      });
    }

    currentSession = {
      ...currentSession,
      messages: [...currentSession.messages, ...toolMessages],
      updatedAt: deps.clock.now().toISOString(),
    };
  }

  await saveIfEnabled(currentSession);
  throw new MaxIterationsReachedError(input.maxIterations);
}
