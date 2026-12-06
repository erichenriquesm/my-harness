import type {
  LlmFinishReason,
  LlmStreamEvent,
  LlmTurnInput,
  Message,
  ReasoningEffort,
  ToolCall,
} from "../../core/types.ts";
import type { IdGenerator, LlmProvider } from "../../runtime/contracts.ts";
import { type RetryOptions, withExponentialBackoff } from "../retry.ts";
import { classifyHttpLlmError, HttpStatusError, parseSseStream } from "../sse.ts";

export interface AnthropicProviderOptions {
  readonly apiKey: string;
  readonly idGenerator: IdGenerator;
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  readonly retryOptions?: Partial<RetryOptions>;
}

const DEFAULT_BASE_URL = "https://api.anthropic.com";
const DEFAULT_TIMEOUT_MS = 60_000;
const ANTHROPIC_VERSION = "2023-06-01";
const THINKING_BUDGETS: Record<Exclude<ReasoningEffort, "off" | "auto">, number> = {
  low: 1024,
  medium: 4096,
  high: 16384,
};

function mapMessagesToAnthropic(messages: readonly Message[]): {
  readonly system?: string;
  readonly messages: Record<string, unknown>[];
} {
  const systemParts: string[] = [];
  const mapped: Record<string, unknown>[] = [];

  for (const msg of messages) {
    if (msg.role === "system") {
      if (msg.content.trim().length > 0) systemParts.push(msg.content);
      continue;
    }

    if (msg.role === "user") {
      mapped.push({ role: "user", content: [{ type: "text", text: msg.content }] });
      continue;
    }

    if (msg.role === "tool") {
      if (!msg.toolResult) continue;
      mapped.push({
        role: "user",
        content: [
          {
            type: "tool_result",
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
      blocks.push({ type: "text", text: msg.content });
    }
    if (msg.toolCalls) {
      for (const call of msg.toolCalls) {
        blocks.push({
          type: "tool_use",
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

function mapStopReason(reason: unknown): LlmFinishReason {
  if (reason === "max_tokens") return "MAX_TOKENS";
  if (reason === "tool_use") return "TOOL_CALLS";
  if (reason === "end_turn") return "STOP";
  return "OTHER";
}

export class AnthropicLlmProvider implements LlmProvider {
  private readonly apiKey: string;
  private readonly idGenerator: IdGenerator;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly retryOptions?: Partial<RetryOptions>;

  constructor(options: AnthropicProviderOptions) {
    this.apiKey = options.apiKey;
    this.idGenerator = options.idGenerator;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.retryOptions = options.retryOptions;
  }

  async *streamTurn(input: LlmTurnInput, signal?: AbortSignal): AsyncIterable<LlmStreamEvent> {
    const { system, messages } = mapMessagesToAnthropic(input.messages);
    const thinkingBudget =
      input.reasoningEffort !== "off" && input.reasoningEffort !== "auto"
        ? THINKING_BUDGETS[input.reasoningEffort]
        : undefined;

    const body: Record<string, unknown> = {
      model: input.model,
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
    };

    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(new Error("Anthropic request timed out")), this.timeoutMs);
    const onExternalAbort = () => timeoutController.abort(signal?.reason);
    signal?.addEventListener("abort", onExternalAbort, { once: true });

    try {
      const response = await withExponentialBackoff(
        async () => {
          const res = await fetch(`${this.baseUrl}/v1/messages`, {
            method: "POST",
            headers: {
              "x-api-key": this.apiKey,
              "anthropic-version": ANTHROPIC_VERSION,
              "content-type": "application/json",
            },
            body: JSON.stringify(body),
            signal: timeoutController.signal,
          });
          if (!res.ok) {
            const errText = await res.text();
            throw new HttpStatusError(res.status, errText || `HTTP ${res.status}`);
          }
          return res;
        },
        classifyHttpLlmError,
        this.retryOptions,
        timeoutController.signal,
      );

      if (!response.body) {
        throw new Error("Anthropic response missing stream body.");
      }

      let content = "";
      let finishReason: LlmFinishReason = "STOP";
      let promptTokens = 0;
      let completionTokens = 0;
      const blocks: Record<string, unknown>[] = [];
      const partialToolJson = new Map<number, string>();
      const toolCalls: ToolCall[] = [];

      for await (const sse of parseSseStream(response.body)) {
        if (sse.data === "[DONE]") break;
        const parsed = JSON.parse(sse.data) as Record<string, unknown>;
        const eventType = typeof parsed.type === "string" ? parsed.type : sse.event;

        if (eventType === "message_start") {
          const msg = parsed.message as { usage?: { input_tokens?: number } } | undefined;
          promptTokens = msg?.usage?.input_tokens ?? promptTokens;
          continue;
        }

        if (eventType === "content_block_start") {
          const idx = typeof parsed.index === "number" ? parsed.index : blocks.length;
          const block = (parsed.content_block as Record<string, unknown> | undefined) ?? {};
          blocks[idx] = { ...block };
          if (block.type === "tool_use") {
            partialToolJson.set(idx, "");
          }
          continue;
        }

        if (eventType === "content_block_delta") {
          const idx = typeof parsed.index === "number" ? parsed.index : 0;
          const delta = (parsed.delta as Record<string, unknown> | undefined) ?? {};
          const block = blocks[idx];

          if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
            if (block) block.thinking = `${String(block.thinking ?? "")}${delta.thinking}`;
            yield { type: "thought_delta", text: delta.thinking };
            continue;
          }
          if (delta.type === "signature_delta" && typeof delta.signature === "string") {
            if (block) block.signature = `${String(block.signature ?? "")}${delta.signature}`;
            continue;
          }
          if (delta.type === "text_delta" && typeof delta.text === "string") {
            if (block) block.text = `${String(block.text ?? "")}${delta.text}`;
            content += delta.text;
            yield { type: "text_delta", text: delta.text };
            continue;
          }
          if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") {
            partialToolJson.set(idx, `${partialToolJson.get(idx) ?? ""}${delta.partial_json}`);
          }
          continue;
        }

        if (eventType === "content_block_stop") {
          const idx = typeof parsed.index === "number" ? parsed.index : 0;
          const block = blocks[idx];
          if (block?.type === "tool_use") {
            const rawArgs = partialToolJson.get(idx) ?? "{}";
            const parsedArgs = rawArgs.trim().length > 0 ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
            block.input = parsedArgs;
            toolCalls.push({
              id: typeof block.id === "string" ? block.id : this.idGenerator.next(),
              name: String(block.name ?? ""),
              args: parsedArgs,
            });
          }
          continue;
        }

        if (eventType === "message_delta") {
          const delta = parsed.delta as { stop_reason?: unknown } | undefined;
          if (delta?.stop_reason) {
            finishReason = mapStopReason(delta.stop_reason);
          }
          const usage = parsed.usage as { output_tokens?: number } | undefined;
          completionTokens = usage?.output_tokens ?? completionTokens;
        }
      }

      if (toolCalls.length > 0 && finishReason === "STOP") {
        finishReason = "TOOL_CALLS";
      }

      yield {
        type: "turn_complete",
        content,
        toolCalls,
        finishReason,
        usage: {
          promptTokens,
          completionTokens,
          totalTokens: promptTokens + completionTokens,
        },
        providerMetadata: blocks.length > 0 ? { anthropicBlocks: blocks } : undefined,
      };
    } catch (error) {
      throw classifyHttpLlmError(error);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onExternalAbort);
    }
  }
}
