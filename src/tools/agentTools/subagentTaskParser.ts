import type { ReasoningEffort, SubagentTaskInput } from "../../core/types.ts";

const VALID_REASONING = new Set<ReasoningEffort>(["off", "low", "medium", "high", "auto"]);

export function parseSubagentTask(raw: unknown): SubagentTaskInput | string {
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
