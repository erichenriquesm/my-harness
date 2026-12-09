import type { LlmFinishReason, LlmTurnInput, Message, ReasoningEffort } from "../../core/types.ts";
import { OPENAI_PROTOCOL } from "../protocolConstants.ts";

function mapReasoningEffort(input: LlmTurnInput): Exclude<ReasoningEffort, "off" | "auto"> | "none" | undefined {
  const { model, reasoningEffort, tools } = input;
  if (/^gpt-(?:4(?:\.1|o)?|3\.5)(?:-|$)/i.test(model)) {
    return undefined;
  }
  if (/^(?:gpt-5\.6-sol|gpt-6-(?:sol|luna))(?:-\d{4}-\d{2}-\d{2})?$/i.test(model)) {
    // Chat Completions requires reasoning to be disabled for function tools on these models.
    if (reasoningEffort === "off" || tools.length > 0) return "none";
  }
  return reasoningEffort === "off" || reasoningEffort === "auto" ? undefined : reasoningEffort;
}

function mapMessagesToOpenAI(messages: readonly Message[]): Record<string, unknown>[] {
  const mapped: Record<string, unknown>[] = [];

  for (const msg of messages) {
    if (msg.role === "system" || msg.role === "user") {
      mapped.push({ role: msg.role, content: msg.content });
      continue;
    }

    if (msg.role === "tool") {
      if (!msg.toolResult) continue;
      mapped.push({
        role: "tool",
        tool_call_id: msg.toolResult.toolCallId,
        content: msg.toolResult.output,
      });
      continue;
    }

    const toolCalls = msg.toolCalls?.map((call) => ({
      id: call.id,
      type: OPENAI_PROTOCOL.functionToolType,
      function: {
        name: call.name,
        arguments: JSON.stringify(call.args),
      },
    }));

    mapped.push({
      role: "assistant",
      content: msg.content.length > 0 ? msg.content : null,
      ...(toolCalls && toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    });
  }

  return mapped;
}

export function mapFinishReason(raw: unknown): LlmFinishReason {
  if (raw === OPENAI_PROTOCOL.finishReason.tokenLimit) return "MAX_TOKENS";
  if (raw === OPENAI_PROTOCOL.finishReason.toolCalls) return "TOOL_CALLS";
  if (raw === OPENAI_PROTOCOL.finishReason.complete) return "STOP";
  return "OTHER";
}

export function mapOpenAIRequest(input: LlmTurnInput): Record<string, unknown> {
  const reasoningEffort = mapReasoningEffort(input);

  return {
    model: input.model,
    stream: true,
    stream_options: { include_usage: true },
    messages: mapMessagesToOpenAI(input.messages),
    ...(input.tools.length > 0
      ? {
          tools: input.tools.map((t) => ({
            type: OPENAI_PROTOCOL.functionToolType,
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parametersJsonSchema,
            },
          })),
        }
      : {}),
    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
  };
}
