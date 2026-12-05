import type { TaskPlan } from "./types.ts";

export interface SystemPromptInput {
  readonly repoRoot: string;
  readonly plan: TaskPlan | null;
  readonly gitBranch?: string;
}

export function buildSystemPrompt(input: SystemPromptInput): string {
  const lines: string[] = [
    "You are a local software engineering coding harness running in the developer's terminal.",
    "Runtime: Bun + TypeScript environment.",
    `Workspace root: ${input.repoRoot}`,
  ];

  if (input.gitBranch) {
    lines.push(`Current Git branch: ${input.gitBranch}`);
  }

  lines.push(
    "",
    "Guidelines:",
    "- Always inspect files and directory structure before making assumptions or edits.",
    "- Prefer targeted reads (line ranges) and exact edits/patches.",
    "- Run relevant tests, lint, or build commands after code changes to verify correctness.",
    "- For multi-step tasks, use updatePlan to track progress clearly.",
    "- Never fabricate file paths, symbol names, or command outputs you did not observe.",
    "- Respect workspace boundaries and user approval decisions; if a sensitive command is denied, adapt safely without retrying the exact blocked command.",
  );

  if (input.plan && input.plan.items.length > 0) {
    lines.push("", "Active task plan:");
    for (const item of input.plan.items) {
      lines.push(`- [${item.status}] ${item.id}: ${item.title}`);
    }
  }

  return lines.join("\n");
}
