import type { PermissionMode } from "./permissions.ts";
import type { ReasoningEffort } from "./messages.ts";

export interface HarnessConfig {
  readonly provider: string;
  readonly apiKey: string;
  readonly model: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly permissionMode: PermissionMode;
  readonly contextWindowTokens: number;
  readonly commandTimeoutMs: number;
  readonly maxIterations: number;
  readonly harnessHomeDir: string;
}
