import type { Session } from "../../core/types.ts";
import { compactContext } from "../compactContext.ts";
import type { RunAgentTurnDeps, RunAgentTurnInput } from "./types.ts";

export async function compactTurnContext(
  session: Session,
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
  signal?: AbortSignal,
): Promise<Session> {
  const result = await compactContext({
    messages: session.messages,
    plan: session.plan,
    model: session.model,
    reasoningEffort: session.reasoningEffort,
    lastPromptTokens: session.tokenUsage.lastPromptTokens,
    contextWindowTokens: input.contextWindowTokens,
  }, deps, signal);
  if (!result.compacted) return session;

  await deps.auditLogger.log({
    timestamp: deps.clock.now().toISOString(),
    sessionId: session.id,
    eventType: "compaction",
    summary: "Context compacted automatically at >= 80% window",
    ok: true,
  });
  return { ...session, messages: result.messages };
}
