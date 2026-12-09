import type { ToolDefinition, ToolExecutionContext, ToolResult } from "../../core/types.ts";

export interface ToolExecutor {
  readonly definition: ToolDefinition;
  execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult>;
}
