import type {
  LlmFinishReason,
  LlmStreamEvent,
  LlmTurnInput,
  ToolCall,
} from "../../core/types.ts";
import type { IdGenerator, LlmProvider } from "../../runtime/contracts.ts";
import { openStreamAttempt, withRetryStream } from "../retry.ts";
import type { RetryOptions } from "../types/retry.ts";
import type { AnthropicProviderOptions } from "../types/providers.ts";
import { classifyHttpLlmError, HttpStatusError } from "../httpErrorClassifier.ts";
import { parseSseStream } from "../sse.ts";
import { ANTHROPIC_PROTOCOL, HTTP_PROTOCOL, SSE_PROTOCOL } from "../protocolConstants.ts";
import { mapAnthropicRequest, mapStopReason } from "./anthropicMapper.ts";

export type { AnthropicProviderOptions } from "../types/providers.ts";

const DEFAULT_BASE_URL = "https://api.anthropic.com";
const DEFAULT_TIMEOUT_MS = 60_000;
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
    const body = mapAnthropicRequest(input);

    const attempt = yield* withRetryStream(
      () =>
        openStreamAttempt({
          timeoutMs: this.timeoutMs,
          timeoutMessage: "Anthropic request timed out",
          signal,
          operation: async (attemptSignal) => {
            const res = await fetch(`${this.baseUrl}${ANTHROPIC_PROTOCOL.messagesPath}`, {
              method: HTTP_PROTOCOL.postMethod,
              headers: {
                [ANTHROPIC_PROTOCOL.apiKeyHeader]: this.apiKey,
                [ANTHROPIC_PROTOCOL.versionHeader]: ANTHROPIC_PROTOCOL.apiVersion,
                [HTTP_PROTOCOL.contentTypeHeader]: HTTP_PROTOCOL.jsonMediaType,
              },
              body: JSON.stringify(body),
              signal: attemptSignal,
            });
            if (!res.ok) {
              const errText = await res.text();
              throw new HttpStatusError(res.status, errText || `HTTP ${res.status}`);
            }
            return res;
          },
        }),
      classifyHttpLlmError,
      this.retryOptions,
      signal,
    );

    try {
      const response = attempt.stream;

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
        if (sse.data === SSE_PROTOCOL.streamDoneMarker) break;
        const parsed = JSON.parse(sse.data) as Record<string, unknown>;
        const eventType = typeof parsed.type === "string" ? parsed.type : sse.event;

        if (eventType === ANTHROPIC_PROTOCOL.eventType.messageStart) {
          const msg = parsed.message as { usage?: { input_tokens?: number } } | undefined;
          promptTokens = msg?.usage?.input_tokens ?? promptTokens;
          continue;
        }

        if (eventType === ANTHROPIC_PROTOCOL.eventType.contentBlockStart) {
          const idx = typeof parsed.index === "number" ? parsed.index : blocks.length;
          const block = (parsed.content_block as Record<string, unknown> | undefined) ?? {};
          blocks[idx] = { ...block };
          if (block.type === ANTHROPIC_PROTOCOL.contentBlockType.toolUse) {
            partialToolJson.set(idx, "");
          }
          continue;
        }

        if (eventType === ANTHROPIC_PROTOCOL.eventType.contentBlockDelta) {
          const idx = typeof parsed.index === "number" ? parsed.index : 0;
          const delta = (parsed.delta as Record<string, unknown> | undefined) ?? {};
          const block = blocks[idx];

          if (delta.type === ANTHROPIC_PROTOCOL.deltaType.thinking && typeof delta.thinking === "string") {
            if (block) block.thinking = `${String(block.thinking ?? "")}${delta.thinking}`;
            yield { type: "thought_delta", text: delta.thinking };
            continue;
          }
          if (delta.type === ANTHROPIC_PROTOCOL.deltaType.signature && typeof delta.signature === "string") {
            if (block) block.signature = `${String(block.signature ?? "")}${delta.signature}`;
            continue;
          }
          if (delta.type === ANTHROPIC_PROTOCOL.deltaType.text && typeof delta.text === "string") {
            if (block) block.text = `${String(block.text ?? "")}${delta.text}`;
            content += delta.text;
            yield { type: "text_delta", text: delta.text };
            continue;
          }
          if (delta.type === ANTHROPIC_PROTOCOL.deltaType.inputJson && typeof delta.partial_json === "string") {
            partialToolJson.set(idx, `${partialToolJson.get(idx) ?? ""}${delta.partial_json}`);
          }
          continue;
        }

        if (eventType === ANTHROPIC_PROTOCOL.eventType.contentBlockStop) {
          const idx = typeof parsed.index === "number" ? parsed.index : 0;
          const block = blocks[idx];
          if (block?.type === ANTHROPIC_PROTOCOL.contentBlockType.toolUse) {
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

        if (eventType === ANTHROPIC_PROTOCOL.eventType.messageDelta) {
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

      attempt.signal.throwIfAborted();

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
      throw classifyHttpLlmError(attempt.signal.aborted ? attempt.signal.reason : error);
    } finally {
      attempt.close();
    }
  }
}
