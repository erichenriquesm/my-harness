import type { ToolDefinition } from "../core/types.ts";
import type { ToolExecutor, ToolRegistry } from "../runtime/contracts.ts";

const ORCHESTRATION_TOOLS = new Set(["defineAgent", "invokeAgent", "orchestrateAgents"]);

export interface ScopedToolRegistryOptions {
  readonly allowedTools?: readonly string[];
  readonly depth: number;
  readonly maxDepth: number;
}

export class ScopedToolRegistry implements ToolRegistry {
  private readonly baseRegistry: ToolRegistry;
  private readonly allowedSet: ReadonlySet<string> | null;
  private readonly blockOrchestration: boolean;

  constructor(baseRegistry: ToolRegistry, options: ScopedToolRegistryOptions) {
    this.baseRegistry = baseRegistry;
    this.allowedSet = options.allowedTools ? new Set(options.allowedTools) : null;
    this.blockOrchestration = options.depth >= options.maxDepth;
  }

  private isPermitted(name: string): boolean {
    if (this.blockOrchestration && ORCHESTRATION_TOOLS.has(name)) {
      return false;
    }
    if (this.allowedSet && !this.allowedSet.has(name)) {
      return false;
    }
    return true;
  }

  getDefinitions(): readonly ToolDefinition[] {
    return this.baseRegistry.getDefinitions().filter((def) => this.isPermitted(def.name));
  }

  get(name: string): ToolExecutor | undefined {
    if (!this.isPermitted(name)) return undefined;
    return this.baseRegistry.get(name);
  }
}
