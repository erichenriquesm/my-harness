import type { ToolDefinition, ToolExecutionContext, ToolResult } from "../../core/types.ts";
import type { ToolExecutor } from "../../runtime/contracts.ts";
import { parseSubagentTask } from "./subagentTaskParser.ts";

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
