import type { ToolDefinition } from "../../core/types.ts";
import type { ToolExecutor } from "./toolExecutor.ts";

export interface ToolRegistry {
  getDefinitions(): readonly ToolDefinition[];
  get(name: string): ToolExecutor | undefined;
}
