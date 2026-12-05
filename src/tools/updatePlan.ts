import type { TaskPlan, TaskPlanItem, TaskStatus, ToolDefinition, ToolExecutionContext, ToolResult } from "../core/types.ts";
import type { ToolExecutor } from "../runtime/contracts.ts";

const VALID_STATUSES = new Set<TaskStatus>(["pending", "in_progress", "completed", "failed"]);

export function parseTaskPlan(rawItems: unknown): TaskPlan | string {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return "items must be a non-empty array of plan steps.";
  }

  const items: TaskPlanItem[] = [];
  for (let i = 0; i < rawItems.length; i++) {
    const raw = rawItems[i];
    if (typeof raw !== "object" || raw === null) {
      return `Item at index ${i} must be an object.`;
    }
    const rec = raw as Record<string, unknown>;
    const id = typeof rec.id === "string" && rec.id.trim().length > 0 ? rec.id.trim() : String(i + 1);
    const title = typeof rec.title === "string" ? rec.title.trim() : "";
    const status = typeof rec.status === "string" && VALID_STATUSES.has(rec.status as TaskStatus)
      ? (rec.status as TaskStatus)
      : null;

    if (title.length === 0 || !status) {
      return `Item at index ${i} requires non-empty title and valid status (pending|in_progress|completed|failed).`;
    }

    items.push({ id, title, status });
  }

  return { items };
}

export class UpdatePlanTool implements ToolExecutor {
  readonly definition: ToolDefinition = {
    name: "updatePlan",
    description: "Creates or updates the session's structured task plan.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              status: { type: "string", enum: ["pending", "in_progress", "completed", "failed"] },
            },
            required: ["title", "status"],
          },
        },
      },
      required: ["items"],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const parsed = parseTaskPlan(args.items);
    if (typeof parsed === "string") {
      return { toolCallId: "", toolName: "updatePlan", ok: false, output: parsed };
    }

    context.onPlanUpdated?.(parsed);
    const formatted = parsed.items.map((item) => `[${item.status}] ${item.id}: ${item.title}`).join("\n");
    return {
      toolCallId: "",
      toolName: "updatePlan",
      ok: true,
      output: `Plan updated:\n${formatted}`,
    };
  }
}
