import type { Message, TaskPlan } from "../core/types.ts";
import type {
  CompactContextDeps,
  CompactContextInput,
  CompactContextResult,
  ContextUsageInput,
  SummarizeMessagesInput,
} from "./compactContext/types/index.ts";

const COMPACTION_THRESHOLD_RATIO = 0.8;
const MIN_MESSAGES_TO_KEEP = 4;

export type {
  CompactContextDeps,
  CompactContextInput,
  CompactContextResult,
  ContextUsageInput,
  SummarizeMessagesInput,
} from "./compactContext/types/index.ts";

export async function compactContext(
  input: CompactContextInput,
  deps: CompactContextDeps,
  signal?: AbortSignal,
): Promise<CompactContextResult> {
  if (!input.force && !shouldCompactContext(input)) {
    return { compacted: false, messages: input.messages };
  }

  const candidate = prepareCompaction(input.messages);
  if (!candidate) return { compacted: false, messages: input.messages };
  const summaryText = await summarizeMessages({ messages: candidate.omittedMessages, input, deps, signal });
  return createCompactedResult(candidate, summaryText, deps);
}

export function shouldCompactContext(input: ContextUsageInput): boolean {
  if (input.contextWindowTokens <= 0) return false;
  return input.lastPromptTokens >= input.contextWindowTokens * COMPACTION_THRESHOLD_RATIO;
}

/** Finds a user-message boundary so a tool call and its result are never split apart. */
function findSafeCutIndex(messages: readonly Message[], desiredTailCount: number): number {
  const startSearch = Math.max(0, messages.length - desiredTailCount);
  for (let index = startSearch; index < messages.length; index++) {
    if (messages[index]?.role === "user") return index;
  }
  return -1;
}

function prepareCompaction(messages: readonly Message[]) {
  const systemMessages = messages.filter((message) => message.role === "system");
  const conversation = messages.filter((message) => message.role !== "system");
  if (conversation.length <= MIN_MESSAGES_TO_KEEP) return undefined;

  const cutIndex = findSafeCutIndex(conversation, MIN_MESSAGES_TO_KEEP);
  if (cutIndex <= 0) return undefined;
  return {
    systemMessages,
    omittedMessages: conversation.slice(0, cutIndex),
    retainedMessages: conversation.slice(cutIndex),
  };
}

function createCompactedResult(
  candidate: NonNullable<ReturnType<typeof prepareCompaction>>,
  summaryText: string,
  deps: CompactContextDeps,
): CompactContextResult {
  const compactedNotice: Message = {
    id: deps.idGenerator.next(),
    role: "user",
    content: `[Compacted session context]\n${summaryText || "Earlier context summarized."}`,
    createdAt: deps.clock.now().toISOString(),
  };
  return {
    compacted: true,
    messages: [...candidate.systemMessages, compactedNotice, ...candidate.retainedMessages],
    summaryText,
  };
}

async function summarizeMessages(request: SummarizeMessagesInput): Promise<string> {
  const { messages, input, deps, signal } = request;
  const message = createSummaryMessage(messages, input, deps);
  return collectSummaryText(deps.llmProvider, input.model, message, signal);
}

function createSummaryMessage(messages: readonly Message[], input: CompactContextInput, deps: CompactContextDeps): Message {
  return {
    id: deps.idGenerator.next(),
    role: "user",
    content: buildSummaryPrompt(messages, input.plan),
    createdAt: deps.clock.now().toISOString(),
  };
}

async function collectSummaryText(
  llmProvider: CompactContextDeps["llmProvider"],
  model: CompactContextInput["model"],
  message: Message,
  signal?: AbortSignal,
): Promise<string> {
  let summaryText = "";
  for await (const event of llmProvider.streamTurn({
    model,
    reasoningEffort: "off",
    messages: [message],
    tools: [],
    includeThoughts: false,
  }, signal)) {
    if (event.type === "turn_complete") summaryText = event.content.trim();
  }
  return summaryText;
}

function buildSummaryPrompt(messages: readonly Message[], plan: TaskPlan | null): string {
  return [
    "Summarize the following engineering session history concisely.",
    "Preserve: current goal, active task plan, modified files, key technical decisions, and unresolved errors.",
    "",
    formatMessagesForSummary(messages, plan),
  ].join("\n");
}

function formatMessagesForSummary(messages: readonly Message[], plan: TaskPlan | null): string {
  const parts: string[] = [];
  if (plan && plan.items.length > 0) {
    parts.push("Active task plan:");
    for (const item of plan.items) parts.push(`- [${item.status}] ${item.id}: ${item.title}`);
    parts.push("");
  }

  parts.push("Conversation segment to summarize:");
  for (const message of messages) {
    if (message.role === "system") continue;
    const toolInfo = message.toolResult
      ? ` [tool:${message.toolResult.toolName} ok=${String(message.toolResult.ok)}]`
      : "";
    parts.push(`${message.role.toUpperCase()}${toolInfo}: ${message.content.slice(0, 1000)}`);
  }
  return parts.join("\n");
}
