import type { ToolResult } from "../../core/types.ts";
import type { UiRenderer } from "../contracts.ts";

export function createSubagentUiBridge(
  subagentId: string,
  agentName: string,
  parentRenderer: UiRenderer,
): UiRenderer {
  return {
    onTextDelta: () => {},
    onToolStart: (toolName, args) => {
      const preview = getToolPreview(args);
      const label = preview ? `${toolName} (${preview.slice(0, 50)})` : toolName;
      parentRenderer.onSubagentProgress?.(subagentId, agentName, label);
    },
    onToolResult: (result: ToolResult) => {
      if (!result.ok) {
        parentRenderer.onSubagentProgress?.(subagentId, agentName, `${result.toolName} failed`);
      }
    },
    onWarning: (message) => {
      parentRenderer.onSubagentProgress?.(subagentId, agentName, `warning: ${message}`);
    },
  };
}

function getToolPreview(args: Record<string, unknown>): string {
  for (const key of ["path", "command", "query"]) {
    const value = args[key];
    if (typeof value === "string") return value;
  }
  return "";
}
