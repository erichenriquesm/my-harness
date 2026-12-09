export const SSE_PROTOCOL = {
  commentPrefix: ":",
  eventFieldPrefix: "event:",
  dataFieldPrefix: "data:",
  streamDoneMarker: "[DONE]",
} as const;

export const HTTP_PROTOCOL = {
  postMethod: "POST",
  authorizationHeader: "authorization",
  contentTypeHeader: "content-type",
  jsonMediaType: "application/json",
  bearerScheme: "Bearer",
} as const;

export const OPENAI_PROTOCOL = {
  chatCompletionsPath: "/v1/chat/completions",
  functionToolType: "function",
  finishReason: {
    complete: "stop",
    tokenLimit: "length",
    toolCalls: "tool_calls",
  },
} as const;

export const ANTHROPIC_PROTOCOL = {
  messagesPath: "/v1/messages",
  apiKeyHeader: "x-api-key",
  versionHeader: "anthropic-version",
  apiVersion: "2023-06-01",
  contentBlockType: {
    text: "text",
    toolUse: "tool_use",
    toolResult: "tool_result",
  },
  stopReason: {
    tokenLimit: "max_tokens",
    toolUse: "tool_use",
    complete: "end_turn",
  },
  eventType: {
    messageStart: "message_start",
    messageDelta: "message_delta",
    contentBlockStart: "content_block_start",
    contentBlockDelta: "content_block_delta",
    contentBlockStop: "content_block_stop",
  },
  deltaType: {
    thinking: "thinking_delta",
    signature: "signature_delta",
    text: "text_delta",
    inputJson: "input_json_delta",
  },
} as const;

export const GEMINI_PROTOCOL = {
  finishReason: {
    tokenLimit: "MAX_TOKENS",
    complete: "STOP",
  },
} as const;
