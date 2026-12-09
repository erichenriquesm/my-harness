import type { StatusState } from "../../../../../src/cli/tui/model.ts";

export function status(overrides: Partial<StatusState> = {}): StatusState {
  return {
    model: "gemini-3.5-flash",
    reasoning: "low",
    permissionMode: "ask",
    lastPromptTokens: 100,
    totalTokens: 200,
    contextWindowTokens: 1000,
    sessionId: "abcdef12-3456-7890",
    gitBranch: "main",
    ...overrides,
  };
}
