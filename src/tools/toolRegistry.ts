import type { ToolDefinition } from "../core/types.ts";
import type { ToolExecutor, ToolRegistry } from "../runtime/contracts.ts";

export class DefaultToolRegistry implements ToolRegistry {
  private readonly executors = new Map<string, ToolExecutor>();

  constructor(tools: readonly ToolExecutor[]) {
    for (const tool of tools) {
      this.executors.set(tool.definition.name, tool);
    }
  }

  getDefinitions(): readonly ToolDefinition[] {
    return [...this.executors.values()].map((tool) => tool.definition);
  }

  get(name: string): ToolExecutor | undefined {
    return this.executors.get(name);
  }
}
