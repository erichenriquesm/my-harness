import type { SlashCommandInput, SlashCommandResult } from "../types/index.ts";
import { SLASH_COMMANDS } from "../catalog.ts";

export async function handleExit(input: SlashCommandInput): Promise<SlashCommandResult> {
  return { handled: true, exit: true, session: input.context.session };
}

export async function handleHelp(input: SlashCommandInput): Promise<SlashCommandResult> {
  const { context } = input;
  context.stdout.write("\nAvailable commands:\n");
  for (const item of SLASH_COMMANDS) {
    context.stdout.write(`  ${item.usage.padEnd(22)} ${item.description}\n`);
  }
  context.stdout.write("\n");
  return { handled: true, session: context.session };
}

export async function handleClear(input: SlashCommandInput): Promise<SlashCommandResult> {
  const { context } = input;
  const session = { ...context.session, messages: [] };
  await context.sessionStore.save(session);
  context.stdout.write("Session conversation cleared.\n");
  return { handled: true, session };
}

export async function handlePlan(input: SlashCommandInput): Promise<SlashCommandResult> {
  const { context } = input;
  if (!context.session.plan || context.session.plan.items.length === 0) {
    context.stdout.write("No active task plan.\n");
    return { handled: true, session: context.session };
  }
  for (const item of context.session.plan.items) {
    context.stdout.write(`  [${item.status}] ${item.id}. ${item.title}\n`);
  }
  return { handled: true, session: context.session };
}

export async function handleBack(input: SlashCommandInput): Promise<SlashCommandResult> {
  const { context } = input;
  const session = { ...context.session, activeAgentId: null };
  await context.sessionStore.save(session);
  context.stdout.write("Switched focus back to main coordinator.\n");
  return { handled: true, session };
}

export async function handleStatus(input: SlashCommandInput): Promise<SlashCommandResult> {
  const { context } = input;
  const pct = context.contextWindowTokens > 0
    ? ((context.session.tokenUsage.lastPromptTokens / context.contextWindowTokens) * 100).toFixed(1)
    : "0.0";
  context.stdout.write([
    `Session:   ${context.session.id}`,
    `Repo:      ${context.session.repoRoot}`,
    `Model:     ${context.session.model}`,
    `Reasoning: ${context.session.reasoningEffort}`,
    `Mode:      ${context.session.permissionMode ?? "ask"}`,
    `Tokens:    ${context.session.tokenUsage.totalTokens} total (last prompt: ${context.session.tokenUsage.lastPromptTokens} / ${context.contextWindowTokens}, ${pct}%)`,
    "",
  ].join("\n"));
  return { handled: true, session: context.session };
}
