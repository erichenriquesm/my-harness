import type {
  AgentDefinition,
  ReasoningEffort,
  SubagentTaskInput,
  ToolDefinition,
  ToolExecutionContext,
  ToolResult,
} from "../core/types.ts";
import type { AuditLogger, Clock, ToolExecutor, ToolRegistry } from "../runtime/contracts.ts";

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

function parseSubagentTask(raw: unknown): SubagentTaskInput | string {
  if (typeof raw !== "object" || raw === null) {
    return "Task must be an object.";
  }
  const rec = raw as Record<string, unknown>;
  const prompt = typeof rec.prompt === "string" ? rec.prompt.trim() : "";
  if (prompt.length === 0) {
    return "Each subagent task requires a non-empty prompt.";
  }

  return {
    agentName: typeof rec.agentName === "string" && rec.agentName.trim().length > 0 ? rec.agentName.trim() : undefined,
    role: typeof rec.role === "string" && rec.role.trim().length > 0 ? rec.role.trim() : undefined,
    systemPrompt: typeof rec.systemPrompt === "string" && rec.systemPrompt.trim().length > 0 ? rec.systemPrompt.trim() : undefined,
    prompt,
    allowedTools: Array.isArray(rec.allowedTools)
      ? rec.allowedTools.filter((t): t is string => typeof t === "string")
      : undefined,
    model: typeof rec.model === "string" && rec.model.trim().length > 0 ? rec.model.trim() : undefined,
    reasoningEffort:
      typeof rec.reasoningEffort === "string" && VALID_REASONING.has(rec.reasoningEffort as ReasoningEffort)
        ? (rec.reasoningEffort as ReasoningEffort)
        : undefined,
    resumeSubagentId:
      typeof rec.resumeSubagentId === "string" && rec.resumeSubagentId.trim().length > 0
        ? rec.resumeSubagentId.trim()
        : undefined,
  };
}

export class InvokeAgentTool implements ToolExecutor {
  readonly definition: ToolDefinition = {
    name: "invokeAgent",
    description: "Invokes a single defined or ad-hoc subagent synchronously and returns its structured result.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        agentName: { type: "string", description: "Name of a previously defined agent." },
        role: { type: "string", description: "Short role label if invoking ad-hoc." },
        systemPrompt: { type: "string", description: "Optional ad-hoc system prompt." },
        prompt: { type: "string", description: "Task prompt for the subagent." },
        allowedTools: { type: "array", items: { type: "string" } },
        resumeSubagentId: { type: "string", description: "Optional existing subagent ID to resume." },
      },
      required: ["prompt"],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    if (!context.runSubagents) {
      return { toolCallId: "", toolName: "invokeAgent", ok: false, output: "Subagent orchestration is unavailable at this depth." };
    }

    const parsed = parseSubagentTask(args);
    if (typeof parsed === "string") {
      return { toolCallId: "", toolName: "invokeAgent", ok: false, output: parsed };
    }

    const results = await context.runSubagents([parsed]);
    const single = results[0];
    return {
      toolCallId: "",
      toolName: "invokeAgent",
      ok: single?.status === "completed",
      output: JSON.stringify(single, null, 2),
    };
  }
}

export class OrchestrateAgentsTool implements ToolExecutor {
  readonly definition: ToolDefinition = {
    name: "orchestrateAgents",
    description: "Executes multiple subagent tasks in parallel (bounded concurrency) and returns ordered results.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        tasks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              agentName: { type: "string" },
              role: { type: "string" },
              systemPrompt: { type: "string" },
              prompt: { type: "string" },
              allowedTools: { type: "array", items: { type: "string" } },
              resumeSubagentId: { type: "string" },
            },
            required: ["prompt"],
          },
        },
      },
      required: ["tasks"],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    if (!context.runSubagents) {
      return { toolCallId: "", toolName: "orchestrateAgents", ok: false, output: "Subagent orchestration is unavailable at this depth." };
    }

    if (!Array.isArray(args.tasks) || args.tasks.length === 0) {
      return { toolCallId: "", toolName: "orchestrateAgents", ok: false, output: "tasks must be a non-empty array." };
    }

    const parsedTasks: SubagentTaskInput[] = [];
    for (const rawTask of args.tasks) {
      const parsed = parseSubagentTask(rawTask);
      if (typeof parsed === "string") {
        return { toolCallId: "", toolName: "orchestrateAgents", ok: false, output: parsed };
      }
      parsedTasks.push(parsed);
    }

    const results = await context.runSubagents(parsedTasks);
    const allOk = results.every((r) => r.status === "completed");
    return {
      toolCallId: "",
      toolName: "orchestrateAgents",
      ok: allOk,
      output: JSON.stringify(results, null, 2),
    };
  }
}
