import type { PermissionMode, ReasoningEffort } from "../../core/types.ts";
import type { SlashCommandInfo } from "./types/index.ts";

export const REASONING_LEVELS: readonly ReasoningEffort[] = ["off", "low", "medium", "high", "auto"];
export const VALID_REASONING = new Set<ReasoningEffort>(REASONING_LEVELS);
export const PERMISSION_MODES: readonly PermissionMode[] = ["ask", "auto-edit", "autonomous"];
export const VALID_PERMISSION_MODES = new Set<PermissionMode>(PERMISSION_MODES);

const GEMINI_MODEL_CHOICES: readonly string[] = [
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.1-pro-preview",
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3-flash-preview",
  "gemini-3.5-pro",
  "gemini-2.5-flash",
];
const ANTHROPIC_MODEL_CHOICES = [
  "claude-opus-4-6",
  "claude-sonnet-4-6",
  "claude-haiku-4-5-20251001",
];
const OPENAI_MODEL_CHOICES = [
  "gpt-5.6-sol",
  "gpt-5.6-terra",
  "gpt-5.5",
  "gpt-4.1",
  "gpt-4o",
];
export const MODEL_CHOICES_BY_PROVIDER = new Map<string, readonly string[]>([
  ["gemini", GEMINI_MODEL_CHOICES],
  ["anthropic", ANTHROPIC_MODEL_CHOICES],
  ["claude", ANTHROPIC_MODEL_CHOICES],
  ["openai", OPENAI_MODEL_CHOICES],
  ["gpt", OPENAI_MODEL_CHOICES],
]);

export const SLASH_COMMANDS: readonly SlashCommandInfo[] = [
  { name: "/help", usage: "/help", description: "Show available commands" },
  { name: "/model", usage: "/model [id]", description: "Switch LLM model (select if omitted)" },
  { name: "/reasoning", usage: "/reasoning [level]", description: "Set reasoning (off|low|medium|high|auto)" },
  { name: "/mode", usage: "/mode [level]", description: "Set permission mode (ask|auto-edit|autonomous)" },
  { name: "/plan", usage: "/plan", description: "Show active task plan" },
  { name: "/agents", usage: "/agents", description: "List & switch between main and subagents" },
  { name: "/agent", usage: "/agent <id|name|main>", description: "Switch active focus to a subagent or main" },
  { name: "/back", usage: "/back", description: "Return focus to main coordinator agent" },
  { name: "/status", usage: "/status", description: "Show model, reasoning, tokens, and session info" },
  { name: "/sessions", usage: "/sessions", description: "List saved sessions for this repository" },
  { name: "/resume", usage: "/resume [session id]", description: "Resume a saved session (select if omitted)" },
  { name: "/export", usage: "/export <path.md> [--session <id>]", description: "Export a session to Markdown (also accepts --session_id)" },
  { name: "/clear", usage: "/clear", description: "Clear conversation messages in current session" },
  { name: "/exit", usage: "/exit", description: "Exit REPL" },
];

export function isLikelyFilePath(token: string): boolean {
  if (!token.startsWith("/")) return false;
  const rest = token.slice(1);
  return rest.includes("/") || rest.includes("\\") || /\.[a-z0-9]{1,8}$/i.test(rest);
}

export function filterSlashCommands(prefix: string): readonly SlashCommandInfo[] {
  const trimmed = prefix.trimStart();
  if (!trimmed.startsWith("/")) return [];
  const token = trimmed.split(/\s+/)[0] ?? "/";
  if (isLikelyFilePath(token)) return [];
  return SLASH_COMMANDS.filter((item) => item.name.startsWith(token));
}
