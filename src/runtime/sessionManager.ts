import { HarnessError } from "../core/errors.ts";
import type { Session, SessionSummary } from "../core/types.ts";
import type { SessionStore } from "./contracts.ts";
import type { OpenSessionInput, SessionManagerDeps } from "./sessionManager/types/index.ts";

export type { OpenSessionInput, SessionManagerDeps } from "./sessionManager/types/index.ts";

export async function openOrCreateSession(
  input: OpenSessionInput,
  deps: SessionManagerDeps,
): Promise<Session> {
  if (input.resumeSessionId) {
    const existing = await deps.sessionStore.findById(input.repoRoot, input.resumeSessionId);
    if (!existing) {
      throw new HarnessError(
        "SESSION_NOT_FOUND",
        `Session "${input.resumeSessionId}" not found for repository "${input.repoRoot}".`,
      );
    }
    return existing;
  }

  if (input.continueLatest) {
    const latest = await deps.sessionStore.findLatest(input.repoRoot);
    if (latest) {
      return latest;
    }
  }

  const nowIso = deps.clock.now().toISOString();
  return {
    id: `ses_${deps.idGenerator.next()}`,
    repoRoot: input.repoRoot,
    model: input.model,
    reasoningEffort: input.reasoningEffort,
    permissionMode: input.permissionMode ?? "ask",
    messages: [],
    plan: null,
    tokenUsage: {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      lastPromptTokens: 0,
    },
    updatedAt: nowIso,
  };
}

export async function listRepoSessions(
  repoRoot: string,
  sessionStore: SessionStore,
): Promise<readonly SessionSummary[]> {
  return await sessionStore.listByRepo(repoRoot);
}
