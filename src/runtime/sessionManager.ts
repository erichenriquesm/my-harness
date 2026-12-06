import { HarnessError } from "../core/errors.ts";
import type { PermissionMode, ReasoningEffort, Session, SessionSummary } from "../core/types.ts";
import type { Clock, IdGenerator, SessionStore } from "./contracts.ts";

export interface OpenSessionInput {
  readonly repoRoot: string;
  readonly model: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly permissionMode?: PermissionMode;
  readonly continueLatest?: boolean;
  readonly resumeSessionId?: string;
}

export interface SessionManagerDeps {
  readonly sessionStore: SessionStore;
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
}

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
