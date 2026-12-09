import type { Session, SessionSummary } from "../../core/types.ts";

export interface SessionStore {
  save(session: Session): Promise<void>;
  findById(repoRoot: string, sessionId: string): Promise<Session | null>;
  findLatest(repoRoot: string): Promise<Session | null>;
  listByRepo(repoRoot: string): Promise<readonly SessionSummary[]>;
}
