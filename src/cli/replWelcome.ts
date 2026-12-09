import { ANSI_BOLD_CYAN, ANSI_DIM, ANSI_RESET, ANSI_CYAN } from "./terminalSequences.ts";
import { buildSystemPrompt, estimateTextTokens } from "../core/systemPrompt.ts";
import type { ContextSummaryInput, ReplWelcomeInput } from "./types/index.ts";

export type { ContextSummaryInput, ReplWelcomeInput } from "./types/index.ts";

export function formatReplWelcome(input: ReplWelcomeInput): string {
  const {
    session,
    contextWindowTokens,
    gitBranch,
    useColor = true,
    projectInstructions,
    toolDefinitionsChars = 0,
  } = input;
  const accent = useColor ? ANSI_BOLD_CYAN : "";
  const dim = useColor ? ANSI_DIM : "";
  const reset = useColor ? ANSI_RESET : "";
  const border = useColor ? ANSI_CYAN : "";

  const branchSuffix = gitBranch ? ` (${gitBranch})` : "";
  const hasRealCount = session.tokenUsage.lastPromptTokens > 0;
  const initialTokens = hasRealCount
    ? session.tokenUsage.lastPromptTokens
    : estimateTextTokens(
        buildSystemPrompt({
          repoRoot: session.repoRoot,
          plan: session.plan,
          gitBranch,
          projectInstructions,
        }),
      ) + Math.ceil(toolDefinitionsChars / 4);
  const contextText = formatContextSummary({
    promptTokens: initialTokens,
    contextWindowTokens,
    estimated: !hasRealCount,
  });

  const loadedParts: string[] = [];
  if (projectInstructions?.agentsMd) loadedParts.push("AGENTS.md");
  if (projectInstructions && projectInstructions.rules.length > 0) {
    loadedParts.push(`${projectInstructions.rules.length} rule(s)`);
  }
  if (projectInstructions && projectInstructions.skills.length > 0) {
    loadedParts.push(`${projectInstructions.skills.length} skill(s)`);
  }

  const lines = [
    "",
    `${border}╭─── ${accent}my-harness${reset}${border} ───────────────────────────────────────────╮${reset}`,
    `${border}│${reset} ${dim}Session:${reset}   ${session.id}`,
    `${border}│${reset} ${dim}Model:${reset}     ${session.model} ${dim}(reasoning: ${session.reasoningEffort} · mode: ${session.permissionMode ?? "ask"})${reset}`,
    `${border}│${reset} ${dim}Context:${reset}   ${contextText}`,
    `${border}│${reset} ${dim}Workspace:${reset} ${session.repoRoot}${dim}${branchSuffix}${reset}`,
  ];

  if (loadedParts.length > 0) {
    lines.push(`${border}│${reset} ${dim}Loaded:${reset}    ${loadedParts.join(" · ")}`);
  }

  lines.push(
    `${border}╰──────────────────────────────────────────────────────────────╯${reset}`,
    `${dim}Enter to send · Shift+Enter or \\+Enter for newline · / for commands · /exit to quit${reset}`,
    "",
  );

  return lines.join("\n");
}

export function formatContextSummary(input: ContextSummaryInput): string {
  const { promptTokens, contextWindowTokens, estimated = false } = input;
  const pct = contextWindowTokens > 0
    ? ((promptTokens / contextWindowTokens) * 100).toFixed(1)
    : "0.0";
  const prefix = estimated && promptTokens > 0 ? "~" : "";
  return `${prefix}${promptTokens.toLocaleString("en-US")} / ${contextWindowTokens.toLocaleString("en-US")} tokens (${pct}%)`;
}

