import type { Writable } from "node:stream";
import { paint, STYLE, type StyledLine } from "../model.ts";

export function writeTranscript(
  stdout: Writable,
  lines: readonly StyledLine[],
  partial: StyledLine | undefined,
  useColor: boolean,
): void {
  if (lines.length === 0 && !partial) return;
  const output = ["", paint(STYLE.dim, "── transcript ──", useColor)];
  for (const line of lines) output.push(paint(line.style, line.text, useColor));
  if (partial) output.push(paint(partial.style, partial.text, useColor));
  stdout.write(`${output.join("\n")}\n`);
}
