import type { PermissionMode, ProjectInstructions, TaskPlan } from "./types.ts";

export interface SystemPromptInput {
  readonly repoRoot: string;
  readonly plan: TaskPlan | null;
  readonly gitBranch?: string;
  readonly permissionMode?: PermissionMode;
  readonly projectInstructions?: ProjectInstructions;
}

export function estimateTextTokens(text: string): number {
  if (text.length === 0) return 0;
  return Math.ceil(text.length / 4);
}

export function buildSystemPrompt(input: SystemPromptInput): string {
  const mode = input.permissionMode ?? "ask";
  const lines: string[] = [
    "You are my-harness, a local software engineering coding harness running in the developer's terminal.",
    "Runtime: Bun + TypeScript environment.",
    `Workspace root: ${input.repoRoot}`,
  ];

  if (input.gitBranch) {
    lines.push(`Current Git branch: ${input.gitBranch}`);
  }
  lines.push(`Active permission mode: ${mode}`);

  lines.push(
    "",
    "Harness Capabilities:",
    "- Exploration & search: readFile (with line ranges), listDirectory, searchText, findFiles (respecting .gitignore).",
    "- File editing: writeFile, editFile, applyPatch (displays colored unified diffs to the user).",
    "- Terminal & Git: runCommand (tests, lint, build, shell) and gitTool (status, diff, log, branch, add, commit, etc.).",
    "- Planning: updatePlan to track multi-step tasks visibly in the terminal.",
    "- Subagents & orchestration: defineAgent (create specialists on demand), invokeAgent (single/resumable subagent), orchestrateAgents (bounded parallel execution).",
    "- Persistence: sessions and redacted audit logs are saved per repository in ~/.harness/ (--continue / --resume).",
    "",
    "User CLI Commands (you can recommend these when relevant):",
    "- /model [id] — switch LLM model (interactive select if omitted)",
    "- /reasoning [off|low|medium|high|auto] — adjust reasoning effort",
    "- /mode [ask|auto-edit|autonomous] — change permission mode (ask is default; destructive commands always require approval)",
    "- /agents, /agent <id|name|main>, /back — inspect and switch between coordinator and subagents",
    "- /plan, /status, /sessions, /resume [session id], /clear, /help, /exit",
    "",
    "Guidelines:",
    "- Always inspect files and directory structure before making assumptions or edits.",
    "- Prefer targeted reads (line ranges) and exact edits/patches.",
    "- Run relevant tests, lint, or build commands after code changes to verify correctness.",
    "- For multi-step tasks, use updatePlan to track progress clearly.",
    "- Use defineAgent + invokeAgent/orchestrateAgents when tasks benefit from isolated exploration or parallel analysis.",
    "- Never fabricate file paths, symbol names, or command outputs you did not observe.",
    "- Respect workspace boundaries and user approval decisions; if a sensitive command is denied, adapt safely without retrying the exact blocked command.",
  );

  const instructions = input.projectInstructions;
  if (instructions?.agentsMd) {
    lines.push("", "## Project Instructions (AGENTS.md)", instructions.agentsMd);
  }

  if (instructions && instructions.rules.length > 0) {
    lines.push("", "## Project Rules (.agents/rules/)");
    for (const rule of instructions.rules) {
      lines.push("", `### ${rule.name}`, rule.content);
    }
  }

  if (instructions && instructions.skills.length > 0) {
    lines.push(
      "",
      "## Available Skills (.agents/skills/)",
      "When a skill is relevant to the user's request, read its SKILL.md with readFile before proceeding:",
    );
    for (const skill of instructions.skills) {
      lines.push(`- **${skill.name}** (${skill.path}): ${skill.description}`);
    }
  }

  if (input.plan && input.plan.items.length > 0) {
    lines.push("", "Active task plan:");
    for (const item of input.plan.items) {
      lines.push(`- [${item.status}] ${item.id}: ${item.title}`);
    }
  }

  return lines.join("\n");
}
