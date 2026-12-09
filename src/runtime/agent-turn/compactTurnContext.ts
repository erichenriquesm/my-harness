import { AUDIT_EVENT_TYPE } from "../../core/types.ts";
import type { Session } from "../../core/types.ts";
import { compactContext } from "../compactContext.ts";
import type { CompactTurnContextInput, RunAgentTurnDeps } from "./types/index.ts";

export async function compactTurnContext(
  input: CompactTurnContextInput,
  deps: RunAgentTurnDeps,
): Promise<Session> {
  const { session, turnInput, signal } = input;
  const result = await compactContext({
    messages: session.messages,
    plan: session.plan,
    model: session.model,
    reasoningEffort: session.reasoningEffort,
    lastPromptTokens: session.tokenUsage.lastPromptTokens,
    contextWindowTokens: turnInput.contextWindowTokens,
  }, deps, signal);
  if (!result.compacted) return session;

  await deps.auditLogger.log({
    timestamp: deps.clock.now().toISOString(),
    sessionId: session.id,
    eventType: AUDIT_EVENT_TYPE.COMPACTION,
    summary: "Context compacted automatically at >= 80% window",
    ok: true,
  });
  return { ...session, messages: result.messages };
}
