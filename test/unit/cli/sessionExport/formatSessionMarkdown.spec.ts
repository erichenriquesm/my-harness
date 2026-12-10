import { describe, expect, it } from "bun:test";
import type { Message, Session, SubagentRun } from "../../../../src/core/types.ts";
import { formatSessionMarkdown } from "../../../../src/cli/sessionExport/formatSessionMarkdown.ts";

const session = (messages: readonly Message[], subagents: readonly SubagentRun[] = []): Session => ({
  id: "ses_123",
  repoRoot: "/work/project",
  model: "test-model",
  reasoningEffort: "low",
  messages,
  plan: null,
  tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, lastPromptTokens: 0 },
  updatedAt: "2026-12-10T12:00:00.000Z",
  subagents,
});

const message = (id: string, role: Message["role"], content: string, extra: Partial<Message> = {}): Message => ({
  id,
  role,
  content,
  createdAt: `2026-12-10T12:00:0${id}.000Z`,
  ...extra,
});

const agent = (messages: readonly Message[], id = "sub_1"): SubagentRun => ({
  id,
  agentName: "explorer",
  role: "inspect storage",
  depth: 1,
  status: "completed",
  model: "test-model",
  reasoningEffort: "low",
  systemPrompt: "private subagent prompt",
  messages,
  tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, lastPromptTokens: 0 },
  updatedAt: "2026-12-10T12:00:00.000Z",
});

describe("formatSessionMarkdown", () => {
  it("TU-01 formats messages, calls, results and subagents in recorded order", () => {
    const document = formatSessionMarkdown(session([
      message("1", "user", "inspect this"),
      message("2", "assistant", "checking", { toolCalls: [{ id: "call_1", name: "readFile", args: { path: "a.ts" } }] }),
      message("3", "tool", "file contents", { toolResult: { toolCallId: "call_1", toolName: "readFile", ok: true, output: "file contents", diff: "+line" } }),
      message("4", "assistant", "done"),
    ], [agent([message("5", "assistant", "agent result")]), agent([message("6", "assistant", "second result")], "sub_2")]));

    expect(document.indexOf("inspect this")).toBeLessThan(document.indexOf("checking"));
    expect(document.indexOf("checking")).toBeLessThan(document.indexOf("Tool call: readFile"));
    expect(document.indexOf("Tool call: readFile")).toBeLessThan(document.indexOf("file contents"));
    expect(document.indexOf("agent result")).toBeLessThan(document.indexOf("second result"));
    expect(document).toContain("Tool result: readFile (id: call\\_1, success)");
    expect(document).toContain("Diff:");
  });

  it("TU-02 omits system prompts and provider metadata", () => {
    const document = formatSessionMarkdown(session([
      message("1", "system", "private system prompt", { providerMetadata: { secret: "hidden" } }),
      message("2", "assistant", "visible", { providerMetadata: { internal: "hidden metadata" } }),
    ], [agent([message("3", "system", "private child prompt")])]));

    expect(document).toContain("visible");
    expect(document).not.toContain("private system prompt");
    expect(document).not.toContain("private child prompt");
    expect(document).not.toContain("hidden metadata");
    expect(document).not.toContain("secret");
    expect(document).not.toContain("private subagent prompt");
  });

  it("TU-03 preserves headings and code fences when content contains Markdown delimiters", () => {
    const document = formatSessionMarkdown(session([
      message("1", "user", "# injected heading\n```\ncontent\n```")
    ]));

    expect(document).toContain("````text\n# injected heading\n```\ncontent\n```\n````");
  });
});
