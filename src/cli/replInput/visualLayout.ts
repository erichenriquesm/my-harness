export interface VisualCursorLayout {
  readonly cursorRow: number;
  readonly cursorCol: number;
  readonly endRow: number;
}

/**
 * Computes 0-based visual row/column for the cursor and the last row of the input block,
 * accounting for line wrapping at `columns`.
 */
export function computeVisualLayout(
  buffer: string,
  cursor: number,
  promptWidth: number,
  continuationWidth: number,
  columns: number,
): VisualCursorLayout {
  const safeCols = Math.max(10, columns);
  const lines = buffer.split("\n");
  let offset = 0;
  let currentRow = 0;
  let cursorRow = 0;
  let cursorCol = 0;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]!;
    const prefixW = idx === 0 ? promptWidth : continuationWidth;
    const totalLen = prefixW + line.length;
    const visualRows = Math.max(1, Math.ceil(Math.max(1, totalLen) / safeCols));

    if (cursor >= offset && cursor <= offset + line.length) {
      const colInLine = prefixW + (cursor - offset);
      if (colInLine > 0 && colInLine % safeCols === 0 && cursor === offset + line.length) {
        cursorRow = currentRow + Math.floor((colInLine - 1) / safeCols);
        cursorCol = safeCols - 1;
      } else {
        cursorRow = currentRow + Math.floor(colInLine / safeCols);
        cursorCol = colInLine % safeCols;
      }
    }

    if (idx === lines.length - 1) {
      const endRow = currentRow + Math.floor(Math.max(0, totalLen - 1) / safeCols);
      return { cursorRow, cursorCol, endRow };
    }

    currentRow += visualRows;
    offset += line.length + 1;
  }

  return { cursorRow, cursorCol, endRow: currentRow };
}
