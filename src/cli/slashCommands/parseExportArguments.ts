import type { ParseExportResult } from "./types/export.ts";

export function parseExportArguments(arg: string): ParseExportResult {
  const trimmed = arg.trim();
  if (!trimmed) return { ok: false, message: "Missing required output path." };

  const match = /^(.*?)\s+--session(?:_id)?\s+(\S+)\s*$/.exec(trimmed);
  const unknownOption = /\s+(--\S+)/.exec(trimmed);
  if (unknownOption && !match) {
    return { ok: false, message: `Unrecognized or incomplete option "${unknownOption[1]}".` };
  }

  const exportPath = (match ? match[1] : trimmed)?.trim();
  if (!exportPath || exportPath.startsWith("--")) {
    return { ok: false, message: "Missing required output path before the session option." };
  }
  if (!exportPath.toLowerCase().endsWith(".md")) {
    return { ok: false, message: `Output path "${exportPath}" must end in .md.` };
  }
  return { ok: true, value: match ? { path: exportPath, sessionId: match[2] } : { path: exportPath } };
}
