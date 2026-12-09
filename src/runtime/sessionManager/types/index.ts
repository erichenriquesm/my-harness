import type { PermissionMode, ReasoningEffort } from "../../../core/types.ts";
import type { Clock, IdGenerator, SessionStore } from "../../contracts.ts";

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
