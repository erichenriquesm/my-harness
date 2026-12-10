import { formatSessionMarkdown } from "../../sessionExport/formatSessionMarkdown.ts";
import { writeSessionMarkdown } from "../../sessionExport/writeSessionMarkdown.ts";
import { SessionExportError } from "../../sessionExport/types/export.ts";
import type { SlashCommandInput, SlashCommandResult } from "../types/index.ts";

export async function handleExport(input: SlashCommandInput): Promise<SlashCommandResult> {
  const { context } = input;
  const parsed = parseExportArguments(input.arg);
  if (!parsed) {
    context.stdout.write("Usage: /export <path.md> [--session <id>]\n");
    return { handled: true, session: context.session };
  }
  try {
    const session = parsed.sessionId
      ? await context.sessionStore.findById(context.session.repoRoot, parsed.sessionId)
      : context.session;
    if (!session) {
      context.stdout.write(`Session ${parsed.sessionId} was not found in this repository.\n`);
      return { handled: true, session: context.session };
    }
    const result = await writeSessionMarkdown({
      repoRoot: session.repoRoot,
      path: parsed.path,
      markdown: formatSessionMarkdown(session),
    });
    context.stdout.write(`Exported session ${session.id} to ${result.absolutePath}. This file may contain sensitive data.\n`);
  } catch (error) {
    const message = error instanceof SessionExportError ? error.message : "Could not export session.";
    context.stdout.write(`${message}\n`);
  }
  return { handled: true, session: context.session };
}

interface ExportArguments {
  readonly path: string;
  readonly sessionId?: string;
}

function parseExportArguments(arg: string): ExportArguments | undefined {
  const trimmed = arg.trim();
  if (!trimmed) return undefined;
  const match = /^(.*?)\s+--session\s+(\S+)\s*$/.exec(trimmed);
  if (trimmed.includes("--session") && !match) return undefined;
  const exportPath = (match ? match[1] : trimmed)?.trim();
  if (!exportPath || exportPath.startsWith("--")) return undefined;
  return match ? { path: exportPath, sessionId: match[2] } : { path: exportPath };
}
