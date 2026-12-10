import type { Message, Session, SubagentRun } from "../../core/types.ts";

export function formatSessionMarkdown(session: Session): string {
  const lines = [
    `# Session ${escapeHeading(session.id)}`,
    "",
    `- Updated: ${session.updatedAt}`,
    `- Model: ${escapeHeading(session.model)}`,
    "",
    "## Main conversation",
    "",
    ...formatMessages(session.messages),
    "",
    "## Subagents",
    "",
    ...(session.subagents ?? []).flatMap(formatSubagent),
  ];
  return `${lines.join("\n").trimEnd()}\n`;
}

function formatSubagent(agent: SubagentRun): string[] {
  return [
    `### Agent ${escapeHeading(agent.id)} · ${escapeHeading(agent.agentName)} · ${agent.status}`,
    "",
    `Role: ${escapeInline(agent.role)}`,
    "",
    ...formatMessages(agent.messages, 4),
    "",
  ];
}

function formatMessages(messages: readonly Message[], headingLevel = 3): string[] {
  return messages.filter((message) => message.role !== "system").flatMap((message, index) =>
    formatMessage(message, index + 1, headingLevel));
}

function formatMessage(message: Message, index: number, headingLevel: number): string[] {
  const role = message.role === "tool" ? "Tool result" : capitalize(message.role);
  const heading = `${"#".repeat(headingLevel)} ${index}. ${role} · ${message.createdAt}`;
  const body = [formatMessageContent(message.content), ...formatToolCalls(message), ...formatToolResult(message)].filter(Boolean);
  return [heading, "", ...body.flatMap((part) => [part, ""])];
}

function formatToolCalls(message: Message): string[] {
  return (message.toolCalls ?? []).flatMap((call) => [
    `Tool call: ${escapeInline(call.name)} (id: ${escapeInline(call.id)})`,
    fenced(JSON.stringify(call.args, null, 2), "json"),
  ]);
}

function formatToolResult(message: Message): string[] {
  if (!message.toolResult) return [];
  const result = message.toolResult;
  return [
    `Tool result: ${escapeInline(result.toolName)} (id: ${escapeInline(result.toolCallId)}, ${result.ok ? "success" : "failed"})`,
    fenced(result.output),
    ...(result.diff ? [`Diff:`, fenced(result.diff, "diff")] : []),
  ];
}

function formatMessageContent(content: string): string {
  if (/^(?:#{1,6}\s|`{3,})/m.test(content)) return fenced(content);
  return content;
}

function fenced(content: string, language = "text"): string {
  const longestFence = Math.max(0, ...Array.from(content.matchAll(/`+/g), (match) => match[0].length));
  const fence = "`".repeat(Math.max(3, longestFence + 1));
  return `${fence}${language}\n${content}\n${fence}`;
}

function escapeHeading(value: string): string {
  return value.replace(/[\\`*{}\[\]<>#+.!|]/g, "\\$&").replace(/\r?\n/g, " ");
}

function escapeInline(value: string): string {
  return value.replace(/[\\`*_\[\]<>]/g, "\\$&").replace(/\r?\n/g, " ");
}

function capitalize(value: string): string {
  return value[0]?.toUpperCase() + value.slice(1);
}
