import { formatSessionMarkdown } from "../../sessionExport/formatSessionMarkdown.ts";
import { writeSessionMarkdown } from "../../sessionExport/writeSessionMarkdown.ts";
import { SessionExportError } from "../../sessionExport/types/export.ts";
import { parseExportArguments } from "../parseExportArguments.ts";
import type { SlashCommandInput, SlashCommandResult } from "../types/index.ts";

export async function handleExport(input: SlashCommandInput): Promise<SlashCommandResult> {
  const { context } = input;
  const parsed = parseExportArguments(input.arg);
  if (!parsed.ok) {
    context.stdout.write(`${parsed.message}\nUsage: /export <path.md> [--session <id>]\n`);
    return { handled: true, session: context.session };
  }
  try {
    const session = parsed.value.sessionId
      ? await context.sessionStore.findById(context.session.repoRoot, parsed.value.sessionId)
      : context.session;
    if (!session) {
      context.stdout.write(`Session ${parsed.value.sessionId} was not found in repository ${context.session.repoRoot}. Use /sessions to list saved sessions.\n`);
      return { handled: true, session: context.session };
    }
    if (session.repoRoot !== context.session.repoRoot) {
      context.stdout.write(`Session ${session.id} belongs to another repository and cannot be exported here.\n`);
      return { handled: true, session: context.session };
    }
    const result = await writeSessionMarkdown({
      repoRoot: session.repoRoot,
      path: parsed.value.path,
      markdown: formatSessionMarkdown(session),
    });
    context.stdout.write(`Exported session ${session.id} to ${result.absolutePath}. This file may contain sensitive data.\n`);
  } catch (error) {
    const message = error instanceof SessionExportError ? error.message : "Could not export session.";
    context.stdout.write(`${message}\n`);
  }
  return { handled: true, session: context.session };
}
