import { isLikelyFilePath } from "./catalog.ts";
import { handleBack, handleClear, handleExit, handleHelp, handlePlan, handleStatus } from "./handlers/basic.ts";
import { handleAgents, handleResume, handleSessions } from "./handlers/navigation.ts";
import { handleMode, handleModel, handleReasoning } from "./handlers/settings.ts";
import { handleExport } from "./handlers/export.ts";
import type { SlashCommandContext, SlashCommandHandler, SlashCommandInput, SlashCommandResult } from "./types/index.ts";

const COMMAND_HANDLERS: Partial<Record<string, SlashCommandHandler>> = {
  "/": handleHelp,
  "/help": handleHelp,
  "/exit": handleExit,
  "/quit": handleExit,
  "/clear": handleClear,
  "/plan": handlePlan,
  "/back": handleBack,
  "/agents": handleAgents,
  "/agent": handleAgents,
  "/sessions": handleSessions,
  "/resume": handleResume,
  "/export": handleExport,
  "/status": handleStatus,
  "/model": handleModel,
  "/reasoning": handleReasoning,
  "/mode": handleMode,
};

export async function handleSlashCommand(input: string, context: SlashCommandContext): Promise<SlashCommandResult> {
  const command = parseCommand(input, context);
  if (!command) return { handled: false, session: context.session };
  const handler = COMMAND_HANDLERS[command.command];
  if (handler) return await handler(command);
  context.stdout.write(`Unknown command "${command.command}". Type /help to see available commands and their usage.\n`);
  return { handled: true, session: context.session };
}

function parseCommand(input: string, context: SlashCommandContext): SlashCommandInput | undefined {
  const trimmed = input.trim();
  if (!trimmed.startsWith("/")) return undefined;
  const [command = "", ...rest] = trimmed.split(/\s+/);
  if (command && isLikelyFilePath(command)) return undefined;
  return { command, arg: rest.join(" ").trim(), context };
}
