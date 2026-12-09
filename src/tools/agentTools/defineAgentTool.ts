import type { AgentDefinition, ReasoningEffort, ToolDefinition, ToolExecutionContext, ToolResult } from "../../core/types.ts";
import type { AuditLogger, Clock, ToolExecutor, ToolRegistry } from "../../runtime/contracts.ts";

const VALID_REASONING = new Set<ReasoningEffort>(["off", "low", "medium", "high", "auto"]);

export interface DefineAgentToolDeps {
  readonly baseRegistry: ToolRegistry;
  readonly auditLogger: AuditLogger;
  readonly clock: Clock;
}

export class DefineAgentTool implements ToolExecutor {
  private readonly deps: DefineAgentToolDeps;

  readonly definition: ToolDefinition = {
    name: "defineAgent",
    description: "Defines or updates a specialized subagent profile for the current session.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Unique kebab-case agent name (not 'main')." },
        description: { type: "string", description: "Short description of when to use this agent." },
        systemPrompt: { type: "string", description: "Focused system instructions for this agent." },
        allowedTools: {
          type: "array",
          items: { type: "string" },
          description: "Optional allowlist of tool names (e.g. ['readFile', 'searchText']).",
        },
        model: { type: "string", description: "Optional model ID override." },
        reasoningEffort: { type: "string", enum: ["off", "low", "medium", "high", "auto"] },
      },
      required: ["name", "description", "systemPrompt"],
    },
  };

  constructor(deps: DefineAgentToolDeps) {
    this.deps = deps;
  }

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    const description = typeof args.description === "string" ? args.description.trim() : "";
    const systemPrompt = typeof args.systemPrompt === "string" ? args.systemPrompt.trim() : "";

    if (name.length === 0 || name === "main" || description.length === 0 || systemPrompt.length === 0) {
      return {
        toolCallId: "",
        toolName: "defineAgent",
        ok: false,
        output: "Required fields: non-empty name (cannot be 'main'), description, and systemPrompt.",
      };
    }

    let allowedTools: readonly string[] | undefined;
    if (args.allowedTools !== undefined) {
      if (!Array.isArray(args.allowedTools) || !args.allowedTools.every((t) => typeof t === "string")) {
        return { toolCallId: "", toolName: "defineAgent", ok: false, output: "allowedTools must be an array of strings." };
      }
      const available = new Set(this.deps.baseRegistry.getDefinitions().map((d) => d.name));
      for (const toolName of args.allowedTools) {
        if (!available.has(toolName)) {
          return {
            toolCallId: "",
            toolName: "defineAgent",
            ok: false,
            output: `Unknown tool "${toolName}" in allowedTools.`,
          };
        }
      }
      allowedTools = args.allowedTools;
    }

    const model = typeof args.model === "string" && args.model.trim().length > 0 ? args.model.trim() : undefined;
    const reasoningEffort =
      typeof args.reasoningEffort === "string" && VALID_REASONING.has(args.reasoningEffort as ReasoningEffort)
        ? (args.reasoningEffort as ReasoningEffort)
        : undefined;

    const definition: AgentDefinition = {
      name,
      description,
      systemPrompt,
      ...(allowedTools ? { allowedTools } : {}),
      ...(model ? { model } : {}),
      ...(reasoningEffort ? { reasoningEffort } : {}),
    };

    if (!context.updateSession || !context.getSession) {
      return {
        toolCallId: "",
        toolName: "defineAgent",
        ok: false,
        output: "Session context is unavailable.",
      };
    }

    context.updateSession((session) => {
      const existing = [...(session.agentDefinitions ?? [])];
      const idx = existing.findIndex((item) => item.name === name);
      if (idx >= 0) {
        existing[idx] = definition;
      }
      if (idx < 0) {
        existing.push(definition);
      }
      return { ...session, agentDefinitions: existing };
    });

    await this.deps.auditLogger.log({
      timestamp: this.deps.clock.now().toISOString(),
      sessionId: context.getSession().id,
      eventType: "subagent_define",
      toolName: "defineAgent",
      summary: `Defined agent "${name}" (${description})`,
      ok: true,
      agentName: name,
      parentAgentId: "main",
    });

    return {
      toolCallId: "",
      toolName: "defineAgent",
      ok: true,
      output: `Agent "${name}" registered${allowedTools ? ` with tools: ${allowedTools.join(", ")}` : ""}.`,
    };
  }
}

