import { PERMISSION_OUTCOME, TOOL_NAME } from "./types.ts";
import type { DestructiveShellPattern, PermissionDecision, PermissionEvaluationInput, PermissionMode } from "./types.ts";
import { isInsideWorkspace } from "./workspacePath.ts";

const PATH_TOOLS = new Set<string>([
  TOOL_NAME.READ_FILE,
  TOOL_NAME.LIST_DIRECTORY,
  TOOL_NAME.SEARCH_TEXT,
  TOOL_NAME.FIND_FILES,
  TOOL_NAME.WRITE_FILE,
  TOOL_NAME.EDIT_FILE,
  TOOL_NAME.APPLY_PATCH,
]);

const WRITE_TOOLS = new Set<string>([TOOL_NAME.WRITE_FILE, TOOL_NAME.EDIT_FILE, TOOL_NAME.APPLY_PATCH]);
const READ_ONLY_GIT_ACTIONS = new Set(["status", "diff", "log", "branch"]);

const DESTRUCTIVE_SHELL_PATTERNS: readonly DestructiveShellPattern[] = [
  { pattern: /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\s+--force|--force\s+--recursive)\b/, reason: "Recursive forced deletion (rm -rf)" },
  { pattern: /\bgit\s+push\b/, reason: "Remote git push operation" },
  { pattern: /\bgit\s+reset\s+--hard\b/, reason: "Destructive git reset --hard" },
  { pattern: /\bgit\s+clean\s+-[a-zA-Z]*f/, reason: "Destructive git clean -f" },
  { pattern: /\bgit\s+branch\s+-D\b/, reason: "Forced branch deletion (git branch -D)" },
  { pattern: /\bgit\s+checkout\s+--\s+\./, reason: "Discarding all working tree changes" },
  { pattern: /\bgit\s+rebase\b/, reason: "Git history rewrite (rebase)" },
  { pattern: /\b(mkfs|dd\s+if=|shutdown|reboot|halt)\b/, reason: "System-level destructive command" },
  { pattern: /\bchmod\s+-R\s+777\s+\//, reason: "Recursive root permission change" },
  { pattern: />\s*\/dev\/sd[a-z]/, reason: "Direct block device write" },
];

const DESTRUCTIVE_GIT_SUBCOMMANDS = new Map<string, string>([
  ["push", "Remote git push operation"],
  ["resetHard", "Destructive git reset --hard"],
  ["clean", "Destructive git clean"],
  ["rebase", "Git history rewrite (rebase)"],
]);

/** Evaluates whether a tool call can execute autonomously or requires explicit user confirmation. */
export function evaluatePermission(input: PermissionEvaluationInput): PermissionDecision {
  const request = { ...input, mode: input.mode ?? "ask" };
  if (PATH_TOOLS.has(request.toolName)) return checkPathTool(request);
  if (request.toolName === TOOL_NAME.RUN_COMMAND) {
    const command = typeof request.args.command === "string" ? request.args.command : "";
    return checkShellCommand(command, request.mode);
  }
  if (request.toolName === TOOL_NAME.GIT) return checkGitTool(request.args, request.mode);
  return { outcome: PERMISSION_OUTCOME.ALLOW };
}

function checkPathTool(input: PermissionEvaluationInput): PermissionDecision {
  const { toolName, args, repoRoot } = input;
  const mode = input.mode ?? "ask";
  const rawPath = typeof args.path === "string" ? args.path : ".";
  if (!isInsideWorkspace(repoRoot, rawPath)) {
    return {
      outcome: PERMISSION_OUTCOME.REQUIRE_CONFIRMATION,
      reason: `Access outside workspace root (${repoRoot})`,
      commandPreview: `${toolName}: ${rawPath}`,
      isDestructive: true,
    };
  }
  if (WRITE_TOOLS.has(toolName) && mode === "ask") {
    return {
      outcome: PERMISSION_OUTCOME.REQUIRE_CONFIRMATION,
      reason: `File modification (${toolName}) in ask mode`,
      commandPreview: `${toolName}: ${rawPath}`,
    };
  }
  return { outcome: PERMISSION_OUTCOME.ALLOW };
}

function checkShellCommand(command: string, mode: PermissionMode): PermissionDecision {
  if (/`[^`]+`|\$\([^)]+\)/.test(command)) {
    return {
      outcome: PERMISSION_OUTCOME.REQUIRE_CONFIRMATION,
      reason: "Command contains subshell evaluation",
      commandPreview: command,
      isDestructive: true,
    };
  }

  const destructivePattern = findDestructiveShellPattern(command);
  if (destructivePattern) return confirmationForDestructiveCommand(command, destructivePattern);

  if (mode !== "autonomous") {
    return {
      outcome: PERMISSION_OUTCOME.REQUIRE_CONFIRMATION,
      reason: `Shell command execution (mode: ${mode})`,
      commandPreview: command,
    };
  }
  return { outcome: PERMISSION_OUTCOME.ALLOW };
}

function findDestructiveShellPattern(command: string): DestructiveShellPattern | undefined {
  for (const segment of splitCommandSegments(command)) {
    const match = DESTRUCTIVE_SHELL_PATTERNS.find((rule) => rule.pattern.test(segment));
    if (match) return match;
  }
  return undefined;
}

function confirmationForDestructiveCommand(command: string, pattern: DestructiveShellPattern): PermissionDecision {
  return {
    outcome: PERMISSION_OUTCOME.REQUIRE_CONFIRMATION,
    reason: pattern.reason,
    commandPreview: command,
    isDestructive: true,
  };
}

function splitCommandSegments(command: string): string[] {
  return command
    .split(/&&|\|\||;|\||\n/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}

function checkGitTool(args: Record<string, unknown>, mode: PermissionMode): PermissionDecision {
  const action = typeof args.action === "string" ? args.action : "";
  const extraArgs = Array.isArray(args.args)
    ? args.args.filter((item): item is string => typeof item === "string")
    : [];
  const preview = `git ${action} ${extraArgs.join(" ")}`.trim();

  if (action === "reset" && extraArgs.includes("--hard")) {
    return { outcome: PERMISSION_OUTCOME.REQUIRE_CONFIRMATION, reason: "Destructive git reset --hard", commandPreview: preview, isDestructive: true };
  }
  if (action === "branch" && extraArgs.includes("-D")) {
    return { outcome: PERMISSION_OUTCOME.REQUIRE_CONFIRMATION, reason: "Forced branch deletion (git branch -D)", commandPreview: preview, isDestructive: true };
  }

  const mappedReason = DESTRUCTIVE_GIT_SUBCOMMANDS.get(action);
  if (mappedReason) {
    return { outcome: PERMISSION_OUTCOME.REQUIRE_CONFIRMATION, reason: mappedReason, commandPreview: preview, isDestructive: true };
  }
  if (READ_ONLY_GIT_ACTIONS.has(action)) return { outcome: PERMISSION_OUTCOME.ALLOW };
  return checkShellCommand(preview, mode);
}
