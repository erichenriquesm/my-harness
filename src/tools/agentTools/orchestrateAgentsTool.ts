import type { SubagentTaskInput, ToolDefinition, ToolExecutionContext, ToolResult } from "../../core/types.ts";
import type { ToolExecutor } from "../../runtime/contracts.ts";
import { parseSubagentTask } from "./subagentTaskParser.ts";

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
