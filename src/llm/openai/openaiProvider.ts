import type {
  LlmFinishReason,
  LlmStreamEvent,
  LlmTurnInput,
  ToolCall,
} from "../../core/types.ts";
import type { IdGenerator, LlmProvider } from "../../runtime/contracts.ts";
import { type RetryOptions, openStreamAttempt, withRetryStream } from "../retry.ts";
import { classifyHttpLlmError, HttpStatusError, parseSseStream } from "../sse.ts";
import { mapOpenAIRequest, mapFinishReason } from "./openaiMapper.ts";

export interface OpenAIProviderOptions {
  readonly apiKey: string;
  readonly idGenerator: IdGenerator;
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  readonly retryOptions?: Partial<RetryOptions>;
}

const DEFAULT_BASE_URL = "https://api.openai.com";
const DEFAULT_TIMEOUT_MS = 60_000;

export class OpenAILlmProvider implements LlmProvider {
  private readonly apiKey: string;
  private readonly idGenerator: IdGenerator;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly retryOptions?: Partial<RetryOptions>;

  constructor(options: OpenAIProviderOptions) {
    this.apiKey = options.apiKey;
    this.idGenerator = options.idGenerator;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.retryOptions = options.retryOptions;
  }

  async *streamTurn(input: LlmTurnInput, signal?: AbortSignal): AsyncIterable<LlmStreamEvent> {
    const body = mapOpenAIRequest(input);

    const attempt = yield* withRetryStream(
      () =>
        openStreamAttempt(this.timeoutMs, "OpenAI request timed out", signal, async (attemptSignal) => {
          const res = await fetch(`${this.baseUrl}/v1/chat/completions`, {
            method: "POST",
            headers: {
              authorization: `Bearer ${this.apiKey}`,
              "content-type": "application/json",
            },
            body: JSON.stringify(body),
            signal: attemptSignal,
          });
          if (!res.ok) {
            const errText = await res.text();
            throw new HttpStatusError(res.status, errText || `HTTP ${res.status}`);
          }
          return res;
        }),
      classifyHttpLlmError,
      this.retryOptions,
      signal,
    );

    try {
      const response = attempt.stream;

      if (!response.body) {
        throw new Error("OpenAI response missing stream body.");
      }

      let content = "";
      let finishReason: LlmFinishReason = "STOP";
      let promptTokens = 0;
      let completionTokens = 0;
      let totalTokens = 0;

      const toolAccumulators = new Map<number, { id: string; name: string; argsJson: string }>();

      for await (const sse of parseSseStream(response.body)) {
        if (sse.data === "[DONE]") break;
        const parsed = JSON.parse(sse.data) as {
          choices?: Array<{
            delta?: {
              content?: string | null;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
            finish_reason?: string | null;
          }>;
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
          };
        };

        if (parsed.usage) {
          promptTokens = parsed.usage.prompt_tokens ?? promptTokens;
          completionTokens = parsed.usage.completion_tokens ?? completionTokens;
          totalTokens = parsed.usage.total_tokens ?? promptTokens + completionTokens;
        }

        const choice = parsed.choices?.[0];
        if (!choice) continue;

        if (choice.finish_reason) {
          finishReason = mapFinishReason(choice.finish_reason);
        }

        const deltaText = choice.delta?.content;
        if (typeof deltaText === "string" && deltaText.length > 0) {
          content += deltaText;
          yield { type: "text_delta", text: deltaText };
        }

        for (const tc of choice.delta?.tool_calls ?? []) {
          const idx = tc.index ?? 0;
          const existing = toolAccumulators.get(idx) ?? {
            id: tc.id ?? this.idGenerator.next(),
            name: "",
            argsJson: "",
          };
          if (tc.id) existing.id = tc.id;
          if (tc.function?.name) existing.name += tc.function.name;
          if (tc.function?.arguments) existing.argsJson += tc.function.arguments;
          toolAccumulators.set(idx, existing);
        }
      }

      const toolCalls: ToolCall[] = [];
      let hasIncompleteToolCall = false;

      for (const [, acc] of [...toolAccumulators.entries()].sort((a, b) => a[0] - b[0])) {
        try {
          const args = acc.argsJson.trim().length > 0
            ? (JSON.parse(acc.argsJson) as Record<string, unknown>)
            : {};
          toolCalls.push({ id: acc.id, name: acc.name, args });
        } catch {
          hasIncompleteToolCall = true;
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
        usage: { promptTokens, completionTokens, totalTokens },
        ...(hasIncompleteToolCall ? { hasIncompleteToolCall } : {}),
      };
    } catch (error) {
      throw classifyHttpLlmError(attempt.signal.aborted ? attempt.signal.reason : error);
    } finally {
      attempt.close();
    }
  }
}
