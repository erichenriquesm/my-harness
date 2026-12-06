import { GoogleGenAI, type Part } from "@google/genai";
import type { LlmFinishReason, LlmStreamEvent, LlmTurnInput, ToolCall } from "../../core/types.ts";
import type { IdGenerator, LlmProvider } from "../../runtime/contracts.ts";
import {
  buildThinkingConfig,
  classifyGeminiError,
  getModelFamily,
  mapFinishReason,
  mapMessagesToGemini,
  mapToolDefinitions,
} from "./geminiMapper.ts";
import { type RetryOptions, withExponentialBackoff } from "../retry.ts";

export interface GeminiProviderOptions {
  readonly apiKey: string;
  readonly idGenerator: IdGenerator;
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  readonly retryOptions?: Partial<RetryOptions>;
}

const DEFAULT_TIMEOUT_MS = 60_000;

export class GeminiLlmProvider implements LlmProvider {
  private readonly ai: GoogleGenAI;
  private readonly idGenerator: IdGenerator;
  private readonly timeoutMs: number;
  private readonly retryOptions?: Partial<RetryOptions>;

  constructor(options: GeminiProviderOptions) {
    this.ai = new GoogleGenAI({
      apiKey: options.apiKey,
      ...(options.baseUrl ? { httpOptions: { baseUrl: options.baseUrl } } : {}),
    });
    this.idGenerator = options.idGenerator;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.retryOptions = options.retryOptions;
  }

  async *streamTurn(input: LlmTurnInput, signal?: AbortSignal): AsyncIterable<LlmStreamEvent> {
    const { systemInstruction, contents } = mapMessagesToGemini(input.messages, input.model);
    const functionDeclarations = mapToolDefinitions(input.tools);
    const thinkingConfig = buildThinkingConfig(input.model, input.reasoningEffort, input.includeThoughts);

    try {
      const stream = await withExponentialBackoff(
        async () => {
          const attemptController = new AbortController();
          const timer = setTimeout(
            () => attemptController.abort(new Error("Gemini request timed out")),
            this.timeoutMs,
          );
          const onExternalAbort = () => attemptController.abort(signal?.reason);
          signal?.addEventListener("abort", onExternalAbort, { once: true });
          try {
            return await this.ai.models.generateContentStream({
              model: input.model,
              contents,
              config: {
                ...(systemInstruction ? { systemInstruction } : {}),
                ...(functionDeclarations.length > 0 ? { tools: [{ functionDeclarations }] } : {}),
                ...(thinkingConfig ? { thinkingConfig } : {}),
                abortSignal: attemptController.signal,
              },
            });
          } finally {
            clearTimeout(timer);
            signal?.removeEventListener("abort", onExternalAbort);
          }
        },
        classifyGeminiError,
        this.retryOptions,
        signal,
      );

      let accumulatedText = "";
      const collectedParts: Part[] = [];
      const toolCalls: ToolCall[] = [];
      let finishReason: LlmFinishReason = "STOP";
      let promptTokens = 0;
      let completionTokens = 0;
      let totalTokens = 0;

      for await (const chunk of stream) {
        const candidate = chunk.candidates?.[0];
        if (candidate?.finishReason) {
          finishReason = mapFinishReason(candidate.finishReason);
        }

        if (chunk.usageMetadata) {
          promptTokens = chunk.usageMetadata.promptTokenCount ?? promptTokens;
          completionTokens = chunk.usageMetadata.candidatesTokenCount ?? completionTokens;
          totalTokens = chunk.usageMetadata.totalTokenCount ?? totalTokens;
        }

        const parts = candidate?.content?.parts ?? [];
        for (const part of parts) {
          collectedParts.push(part);

          if (part.thought && typeof part.text === "string" && part.text.length > 0) {
            yield { type: "thought_delta", text: part.text };
            continue;
          }

          if (typeof part.text === "string" && part.text.length > 0) {
            accumulatedText += part.text;
            yield { type: "text_delta", text: part.text };
          }

          if (part.functionCall && typeof part.functionCall.name === "string") {
            toolCalls.push({
              id: part.functionCall.id ?? this.idGenerator.next(),
              name: part.functionCall.name,
              args: (part.functionCall.args as Record<string, unknown> | undefined) ?? {},
            });
          }
        }
      }

      if (toolCalls.length > 0 && finishReason === "STOP") {
        finishReason = "TOOL_CALLS";
      }

      yield {
        type: "turn_complete",
        content: accumulatedText,
        toolCalls,
        finishReason,
        usage: { promptTokens, completionTokens, totalTokens },
        providerMetadata:
          collectedParts.length > 0
            ? {
                modelFamily: getModelFamily(input.model),
                geminiParts: collectedParts,
              }
            : undefined,
      };
    } catch (error) {
      throw classifyGeminiError(error);
    }
  }
}
