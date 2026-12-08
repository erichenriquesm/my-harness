import { ThinkingLevel, type Content, type FunctionDeclaration, type Part, type ThinkingConfig } from "@google/genai";
import {
  ContextLengthExceededError,
  HarnessError,
  LlmQuotaExceededError,
  LlmTransientError,
} from "../../core/errors.ts";
import type { LlmFinishReason, Message, ReasoningEffort, ToolDefinition } from "../../core/types.ts";

export interface MappedGeminiRequest {
  readonly systemInstruction?: string;
  readonly contents: Content[];
  readonly functionDeclarations: FunctionDeclaration[];
  readonly thinkingConfig?: ThinkingConfig;
}

const GEMINI_25_BUDGETS: Record<ReasoningEffort, number> = {
  off: 0,
  low: 1024,
  medium: 4096,
  high: 16384,
  auto: -1,
};

export function getModelFamily(model: string): "gemini-2.5" | "gemini-3+" {
  return /gemini-2\.5/i.test(model) ? "gemini-2.5" : "gemini-3+";
}

export function buildThinkingConfig(
  model: string,
  effort: ReasoningEffort,
  includeThoughts?: boolean,
): ThinkingConfig | undefined {
  const family = getModelFamily(model);

  if (family === "gemini-2.5") {
    const minimumBudget = /gemini-2\.5-pro(?:-|$)/i.test(model) ? 128 : 0;
    return {
      thinkingBudget: effort === "off" ? minimumBudget : GEMINI_25_BUDGETS[effort],
      includeThoughts: effort === "off" ? false : (includeThoughts ?? true),
    };
  }

  if (effort === "auto") {
    return includeThoughts ? { includeThoughts: true } : undefined;
  }

  if (effort === "off") {
    const supportsMinimal = /gemini-(?:3(?:-flash|\.1-flash-lite|\.5-flash-lite|\.6-flash))(?:-|$)/i.test(model);
    const supportsLow = /gemini-(?:3(?:-pro|\.1-pro|\.8-flash)|4-(?:carbon|argon|neon|hydrogen))(?:-|$)/i.test(model);
    if (!supportsMinimal && !supportsLow) return undefined;
    return {
      thinkingLevel: supportsMinimal ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
      includeThoughts: false,
    };
  }

  const levelMap: Record<"low" | "medium" | "high", ThinkingLevel> = {
    low: ThinkingLevel.LOW,
    medium: /gemini-3-pro(?:-|$)/i.test(model) ? ThinkingLevel.LOW : ThinkingLevel.MEDIUM,
    high: ThinkingLevel.HIGH,
  };

  return {
    thinkingLevel: levelMap[effort],
    includeThoughts: includeThoughts ?? true,
  };
}

export function mapToolDefinitions(tools: readonly ToolDefinition[]): FunctionDeclaration[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parametersJsonSchema: tool.parametersJsonSchema,
  }));
}

export function mapMessagesToGemini(
  messages: readonly Message[],
  targetModel: string,
): { readonly systemInstruction?: string; readonly contents: Content[] } {
  const systemParts: string[] = [];
  const contents: Content[] = [];
  const targetFamily = getModelFamily(targetModel);

  for (const msg of messages) {
    if (msg.role === "system") {
      if (msg.content.trim().length > 0) systemParts.push(msg.content);
      continue;
    }

    if (msg.role === "user") {
      contents.push({ role: "user", parts: [{ text: msg.content }] });
      continue;
    }

    if (msg.role === "tool") {
      if (!msg.toolResult) continue;
      contents.push({
        role: "user",
        parts: [
          {
            functionResponse: {
              id: msg.toolResult.toolCallId,
              name: msg.toolResult.toolName,
              response: {
                ok: msg.toolResult.ok,
                output: msg.toolResult.output,
              },
            },
          },
        ],
      });
      continue;
    }

    // Assistant message: reuse opaque provider parts if from the same model family (preserves thoughtSignature).
    const meta = msg.providerMetadata;
    if (
      meta &&
      meta.modelFamily === targetFamily &&
      Array.isArray(meta.geminiParts) &&
      meta.geminiParts.length > 0
    ) {
      contents.push({ role: "model", parts: meta.geminiParts as Part[] });
      continue;
    }

    const parts: Part[] = [];
    if (msg.content.length > 0) {
      parts.push({ text: msg.content });
    }
    if (msg.toolCalls) {
      for (const call of msg.toolCalls) {
        parts.push({
          functionCall: {
            id: call.id,
            name: call.name,
            args: call.args,
          },
        });
      }
    }
    if (parts.length > 0) {
      contents.push({ role: "model", parts });
    }
  }

  return {
    systemInstruction: systemParts.length > 0 ? systemParts.join("\n\n") : undefined,
    contents,
  };
}

export function mapFinishReason(rawReason: unknown): LlmFinishReason {
  if (rawReason === "MAX_TOKENS") return "MAX_TOKENS";
  if (rawReason === "STOP") return "STOP";
  return "OTHER";
}

function extractCleanErrorMessage(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return trimmed;
  try {
    const parsed = JSON.parse(trimmed) as { error?: { message?: unknown } };
    const inner = parsed?.error?.message;
    if (typeof inner === "string" && inner.trim().length > 0) {
      return extractCleanErrorMessage(inner);
    }
  } catch {
    // Keep original message if not valid JSON.
  }
  return trimmed;
}

export function classifyGeminiError(error: unknown): Error {
  if (error instanceof HarnessError) return error;

  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message: unknown }).message)
        : String(error);
  const message = extractCleanErrorMessage(rawMessage);
  const status =
    typeof error === "object" && error !== null && "status" in error && typeof (error as { status: unknown }).status === "number"
      ? (error as { status: number }).status
      : undefined;

  if (status === 402) {
    return new HarnessError("LLM_QUOTA_EXCEEDED", message);
  }

  if (status === 429 || /RESOURCE_EXHAUSTED|429|exceeded your current quota|quota/i.test(message)) {
    return new LlmQuotaExceededError(message);
  }

  if (
    status === 400 &&
    /(token|context|length|exceeds the maximum|too many tokens)/i.test(message)
  ) {
    return new ContextLengthExceededError(message);
  }

  if (
    (status !== undefined && status >= 500) ||
    /(ECONNRESET|ETIMEDOUT|fetch failed|network|503|502|504)/i.test(message)
  ) {
    return new LlmTransientError(message, status, { cause: error });
  }

  if (error instanceof Error) {
    return new Error(message, { cause: error });
  }
  return new Error(message);
}
