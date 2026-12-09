import type { Content, FunctionDeclaration, ThinkingConfig } from "@google/genai";

export interface MappedGeminiRequest {
  readonly systemInstruction?: string;
  readonly contents: Content[];
  readonly functionDeclarations: FunctionDeclaration[];
  readonly thinkingConfig?: ThinkingConfig;
}

export interface MappedGeminiMessages {
  readonly systemInstruction?: string;
  readonly contents: Content[];
}

export interface MappedAnthropicMessages {
  readonly system?: string;
  readonly messages: Record<string, unknown>[];
}
