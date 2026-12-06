import type { PermissionDecision, PermissionMode } from "./types.ts";
import { isInsideWorkspace } from "./workspacePath.ts";

const PATH_TOOLS = new Set([
  "readFile",
  "listDirectory",
  "searchText",
  "findFiles",
  "writeFile",
  "editFile",
  "applyPatch",
]);

const WRITE_TOOLS = new Set(["writeFile", "editFile", "applyPatch"]);
const READ_ONLY_GIT_ACTIONS = new Set(["status", "diff", "log", "branch"]);

const DESTRUCTIVE_SHELL_PATTERNS: readonly { readonly pattern: RegExp; readonly reason: string }[] = [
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

function splitCommandSegments(command: string): string[] {
  return command
    .split(/&&|\|\||;|\||\n/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}

function checkShellCommand(command: string, mode: PermissionMode): PermissionDecision {
  if (/`[^`]+`|\$\([^)]+\)/.test(command)) {
    return {
      outcome: "require_confirmation",
      reason: "Command contains subshell evaluation",
      commandPreview: command,
      isDestructive: true,
    };
  }

  for (const segment of splitCommandSegments(command)) {
    for (const rule of DESTRUCTIVE_SHELL_PATTERNS) {
      if (rule.pattern.test(segment)) {
        return {
          outcome: "require_confirmation",
          reason: rule.reason,
          commandPreview: command,
          isDestructive: true,
        };
      }
    }
  }

  if (mode !== "autonomous") {
    return {
      outcome: "require_confirmation",
      reason: `Shell command execution (mode: ${mode})`,
      commandPreview: command,
    };
  }

  return { outcome: "allow" };
}

function checkGitTool(args: Record<string, unknown>, mode: PermissionMode): PermissionDecision {
  const action = typeof args.action === "string" ? args.action : "";
  const extraArgs = Array.isArray(args.args)
    ? args.args.filter((item): item is string => typeof item === "string")
    : [];
  const preview = `git ${action} ${extraArgs.join(" ")}`.trim();

  if (action === "reset" && extraArgs.includes("--hard")) {
    return { outcome: "require_confirmation", reason: "Destructive git reset --hard", commandPreview: preview, isDestructive: true };
  }

  if (action === "branch" && extraArgs.includes("-D")) {
    return { outcome: "require_confirmation", reason: "Forced branch deletion (git branch -D)", commandPreview: preview, isDestructive: true };
  }

  const mappedReason = DESTRUCTIVE_GIT_SUBCOMMANDS.get(action);
  if (mappedReason) {
    return { outcome: "require_confirmation", reason: mappedReason, commandPreview: preview, isDestructive: true };
  }

  if (READ_ONLY_GIT_ACTIONS.has(action)) {
    return { outcome: "allow" };
  }

  return checkShellCommand(preview, mode);
}

/**
 * Evaluates whether a tool call can execute autonomously or requires explicit user confirmation.
 */
export function evaluatePermission(
  toolName: string,
  args: Record<string, unknown>,
  repoRoot: string,
  mode: PermissionMode = "ask",
): PermissionDecision {
  if (PATH_TOOLS.has(toolName)) {
    const rawPath = typeof args.path === "string" ? args.path : ".";
    if (!isInsideWorkspace(repoRoot, rawPath)) {
      return {
        outcome: "require_confirmation",
        reason: `Access outside workspace root (${repoRoot})`,
        commandPreview: `${toolName}: ${rawPath}`,
        isDestructive: true,
      };
    }

    if (WRITE_TOOLS.has(toolName) && mode === "ask") {
      return {
        outcome: "require_confirmation",
        reason: `File modification (${toolName}) in ask mode`,
        commandPreview: `${toolName}: ${rawPath}`,
      };
    }

    return { outcome: "allow" };
  }

  if (toolName === "runCommand") {
    const command = typeof args.command === "string" ? args.command : "";
    return checkShellCommand(command, mode);
  }

  if (toolName === "gitTool") {
    return checkGitTool(args, mode);
  }

  return { outcome: "allow" };
}
