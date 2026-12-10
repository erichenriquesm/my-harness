import { formatSessionMarkdown } from "../../sessionExport/formatSessionMarkdown.ts";
import { writeSessionMarkdown } from "../../sessionExport/writeSessionMarkdown.ts";
import { SessionExportError } from "../../sessionExport/types/export.ts";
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

interface ExportArguments {
  readonly path: string;
  readonly sessionId?: string;
}

type ParseExportResult = { readonly ok: true; readonly value: ExportArguments } | { readonly ok: false; readonly message: string };

function parseExportArguments(arg: string): ParseExportResult {
  const trimmed = arg.trim();
  if (!trimmed) return { ok: false, message: "Missing required output path." };
  const match = /^(.*?)\s+--session(?:_id)?\s+(\S+)\s*$/.exec(trimmed);
  const unknownOption = /\s+(--\S+)/.exec(trimmed);
  if (unknownOption && !match) {
    const option = unknownOption[1];
    const suggestion = option === "--session_id" ? ' Did you mean "--session <id>"?' : "";
    return { ok: false, message: `Unrecognized or incomplete option "${option}".${suggestion}` };
  }
  if (!match && /--session(?:_id)?/.test(trimmed)) {
    return { ok: false, message: 'The session option requires an ID, for example "--session ses_123".' };
  }
  const exportPath = (match ? match[1] : trimmed)?.trim();
  if (!exportPath || exportPath.startsWith("--")) return { ok: false, message: "Missing required output path before the session option." };
  if (!exportPath.toLowerCase().endsWith(".md")) return { ok: false, message: `Output path "${exportPath}" must end in .md.` };
  return { ok: true, value: match ? { path: exportPath, sessionId: match[2] } : { path: exportPath } };
}
