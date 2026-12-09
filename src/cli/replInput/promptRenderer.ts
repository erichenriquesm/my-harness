import { filterSlashCommands } from "../slashCommands.ts";
import { computeVisualLayout } from "./visualLayout.ts";
import type { PromptRenderInput } from "./types/index.ts";
import { ANSI_CYAN, ANSI_DIM, ANSI_RESET, CLEAR_TO_END_OF_SCREEN, cursorColumn, cursorUp } from "../terminalSequences.ts";

export function renderPromptInput(input: PromptRenderInput): number {
  const { buffer, cursor, promptPrefix, promptWidth, continuationPrefix, continuationWidth, stdout, useColor } = input;
  const columns = stdout.columns || 80;
  const renderedInput = buffer.split("\n")
    .map((line, index) => `${index === 0 ? promptPrefix : continuationPrefix}${line}`)
    .join("\n");
  const layout = computeVisualLayout({ buffer, cursor, promptWidth, continuationWidth, columns });
  const suggestions = input.showSuggestions && !buffer.includes("\n") && buffer.startsWith("/")
    ? filterSlashCommands(buffer)
    : [];
  const suggestionLines = suggestions.map((item) => renderSuggestionLine(item, useColor));
  const rowsUp = layout.endRow + suggestionLines.length - layout.cursorRow;
  const output = [
    input.previousCursorRow > 0 ? cursorUp(input.previousCursorRow) : "",
    `\r${CLEAR_TO_END_OF_SCREEN}${renderedInput}`,
    suggestionLines.length > 0 ? `\n${suggestionLines.join("\n")}` : "",
    rowsUp > 0 ? cursorUp(rowsUp) : "",
    cursorColumn(layout.cursorCol + 1),
  ].join("");
  stdout.write(output);
  return layout.cursorRow;
}

function renderSuggestionLine(item: { usage: string; description: string }, useColor: boolean): string {
  if (!useColor) return `  ${item.usage.padEnd(22)} ${item.description}`;
  return `  ${ANSI_CYAN}${item.usage.padEnd(22)}${ANSI_RESET} ${ANSI_DIM}${item.description}${ANSI_RESET}`;
}
