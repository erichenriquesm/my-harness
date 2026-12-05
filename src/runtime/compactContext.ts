import type { Message, ReasoningEffort, TaskPlan } from "../core/types.ts";
import type { Clock, IdGenerator, LlmProvider } from "./contracts.ts";

const COMPACTION_THRESHOLD_RATIO = 0.8;
const MIN_MESSAGES_TO_KEEP = 4;

export interface CompactContextInput {
  readonly messages: readonly Message[];
  readonly plan: TaskPlan | null;
  readonly model: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly lastPromptTokens: number;
  readonly contextWindowTokens: number;
  readonly force?: boolean;
}

export interface CompactContextDeps {
  readonly llmProvider: LlmProvider;
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
}

export interface CompactContextResult {
  readonly compacted: boolean;
  readonly messages: readonly Message[];
  readonly summaryText?: string;
}

/**
 * Finds the earliest index >= targetStart that begins on a user message boundary
 * so assistant(toolCalls) and tool(toolResult) pairs are never split apart.
 */
function findSafeCutIndex(messages: readonly Message[], desiredTailCount: number): number {
  const startSearch = Math.max(0, messages.length - desiredTailCount);
  for (let index = startSearch; index < messages.length; index++) {
    const msg = messages[index];
    if (msg && msg.role === "user") {
      return index;
    }
  }
  return -1;
}

function formatMessagesForSummary(messages: readonly Message[], plan: TaskPlan | null): string {
  const parts: string[] = [];

  if (plan && plan.items.length > 0) {
    parts.push("Active task plan:");
    for (const item of plan.items) {
      parts.push(`- [${item.status}] ${item.id}: ${item.title}`);
    }
    parts.push("");
  }

  parts.push("Conversation segment to summarize:");
  for (const msg of messages) {
    if (msg.role === "system") continue;
    const prefix = msg.role.toUpperCase();
    const content = msg.content.slice(0, 1000);
    const toolInfo = msg.toolResult
      ? ` [tool:${msg.toolResult.toolName} ok=${String(msg.toolResult.ok)}]`
      : "";
    parts.push(`${prefix}${toolInfo}: ${content}`);
  }

  return parts.join("\n");
}

export function shouldCompactContext(lastPromptTokens: number, contextWindowTokens: number): boolean {
  if (contextWindowTokens <= 0) return false;
  return lastPromptTokens >= contextWindowTokens * COMPACTION_THRESHOLD_RATIO;
}

export async function compactContext(
  input: CompactContextInput,
  deps: CompactContextDeps,
  signal?: AbortSignal,
): Promise<CompactContextResult> {
  const needsCompaction = input.force || shouldCompactContext(input.lastPromptTokens, input.contextWindowTokens);
  if (!needsCompaction) {
    return { compacted: false, messages: input.messages };
  }

  const systemMessages = input.messages.filter((msg) => msg.role === "system");
  const nonSystemMessages = input.messages.filter((msg) => msg.role !== "system");

  if (nonSystemMessages.length <= MIN_MESSAGES_TO_KEEP) {
    return { compacted: false, messages: input.messages };
  }

  const cutIndex = findSafeCutIndex(nonSystemMessages, MIN_MESSAGES_TO_KEEP);
  if (cutIndex <= 0) {
    return { compacted: false, messages: input.messages };
  }

  const toSummarize = nonSystemMessages.slice(0, cutIndex);
  const recentTail = nonSystemMessages.slice(cutIndex);
  const summaryPrompt = [
    "Summarize the following engineering session history concisely.",
    "Preserve: current goal, active task plan, modified files, key technical decisions, and unresolved errors.",
    "",
    formatMessagesForSummary(toSummarize, input.plan),
  ].join("\n");

  const summaryMessage: Message = {
    id: deps.idGenerator.next(),
    role: "user",
    content: summaryPrompt,
    createdAt: deps.clock.now().toISOString(),
  };

  let summaryText = "";
  for await (const event of deps.llmProvider.streamTurn(
    {
      model: input.model,
      reasoningEffort: "off",
      messages: [summaryMessage],
      tools: [],
      includeThoughts: false,
    },
    signal,
  )) {
    if (event.type === "turn_complete") {
      summaryText = event.content.trim();
    }
  }

  const compactedNotice: Message = {
    id: deps.idGenerator.next(),
    role: "user",
    content: `[Compacted session context]\n${summaryText || "Earlier context summarized."}`,
    createdAt: deps.clock.now().toISOString(),
  };

  return {
    compacted: true,
    messages: [...systemMessages, compactedNotice, ...recentTail],
    summaryText,
  };
}
