import { stripAnsi } from "../../replInput.ts";

export function normalizePrompt(prompt: string, columns: number): string {
  const clean = stripAnsi(prompt).replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  const max = Math.max(4, Math.min(60, columns - 8));
  const text = clean.length > max ? `${clean.slice(0, max - 3)}...` : clean;
  return text.length === 0 ? "❯ " : `${text} `;
}

export function pageStep(rows: number): number {
  return Math.max(1, rows - 8);
}
