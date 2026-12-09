import type { LlmFinishReason, LlmTurnInput, Message, ReasoningEffort } from "../../core/types.ts";
import { ANTHROPIC_PROTOCOL } from "../protocolConstants.ts";
import type { MappedAnthropicMessages } from "../types/mappers.ts";

const THINKING_BUDGETS: Record<Exclude<ReasoningEffort, "off" | "auto">, number> = {
  low: 1024,
  medium: 4096,
  high: 16384,
};

function mapMessagesToAnthropic(messages: readonly Message[]): MappedAnthropicMessages {
  const systemParts: string[] = [];
  const mapped: Record<string, unknown>[] = [];

  for (const msg of messages) {
    if (msg.role === "system") {
      if (msg.content.trim().length > 0) systemParts.push(msg.content);
      continue;
    }

    if (msg.role === "user") {
      mapped.push({ role: "user", content: [{ type: ANTHROPIC_PROTOCOL.contentBlockType.text, text: msg.content }] });
      continue;
    }

    if (msg.role === "tool") {
      if (!msg.toolResult) continue;
      mapped.push({
        role: "user",
        content: [
          {
            type: ANTHROPIC_PROTOCOL.contentBlockType.toolResult,
            tool_use_id: msg.toolResult.toolCallId,
            content: msg.toolResult.output,
            is_error: !msg.toolResult.ok,
          },
        ],
      });
      continue;
    }

    const meta = msg.providerMetadata;
    if (meta && Array.isArray(meta.anthropicBlocks) && meta.anthropicBlocks.length > 0) {
      mapped.push({ role: "assistant", content: meta.anthropicBlocks });
      continue;
    }

    const blocks: Record<string, unknown>[] = [];
    if (msg.content.length > 0) {
      blocks.push({ type: ANTHROPIC_PROTOCOL.contentBlockType.text, text: msg.content });
    }
    if (msg.toolCalls) {
      for (const call of msg.toolCalls) {
        blocks.push({
          type: ANTHROPIC_PROTOCOL.contentBlockType.toolUse,
          id: call.id,
          name: call.name,
          input: call.args,
        });
      }
    }
    if (blocks.length > 0) {
      mapped.push({ role: "assistant", content: blocks });
    }
  }

  return {
    system: systemParts.length > 0 ? systemParts.join("\n\n") : undefined,
    messages: mapped,
  };
}

export function mapStopReason(reason: unknown): LlmFinishReason {
  if (reason === ANTHROPIC_PROTOCOL.stopReason.tokenLimit) return "MAX_TOKENS";
  if (reason === ANTHROPIC_PROTOCOL.stopReason.toolUse) return "TOOL_CALLS";
  if (reason === ANTHROPIC_PROTOCOL.stopReason.complete) return "STOP";
  return "OTHER";
}

export function mapAnthropicRequest(input: LlmTurnInput): Record<string, unknown> {
  const { system, messages } = mapMessagesToAnthropic(input.messages);
  const { model, reasoningEffort } = input;
  const supportsAdaptiveThinking = /^claude-(?:(?:opus|sonnet)-4-[6-9]|(?:opus|sonnet|haiku|fable|mythos)-5)(?:-|$)/i.test(model);
  const explicitEffort = reasoningEffort === "off" || reasoningEffort === "auto" ? undefined : reasoningEffort;
  const thinkingBudget = !supportsAdaptiveThinking && explicitEffort ? THINKING_BUDGETS[explicitEffort] : undefined;
  const canDisableThinking = /^claude-(?:opus-5|sonnet-5|haiku-5-5)(?:-\d{8})?$/i.test(model);
  const usesBetweenTools = /^claude-sonnet-5-5(?:-|$)/i.test(model);

  return {
    model,
    max_tokens: thinkingBudget ? thinkingBudget + 4096 : 8192,
    stream: true,
    messages,
    ...(system ? { system } : {}),
    ...(input.tools.length > 0
      ? {
          tools: input.tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.parametersJsonSchema,
          })),
        }
      : {}),
    ...(thinkingBudget ? { thinking: { type: "enabled", budget_tokens: thinkingBudget } } : {}),
    ...(supportsAdaptiveThinking && reasoningEffort !== "off"
      ? {
          thinking: { type: "adaptive" },
          ...(explicitEffort ? { output_config: { effort: explicitEffort } } : {}),
        }
      : {}),
    ...(reasoningEffort === "off" && canDisableThinking ? { thinking: { type: "disabled" } } : {}),
    ...(reasoningEffort === "off" && usesBetweenTools ? { thinking: { type: "between_tools" } } : {}),
  };
}
