import type { PermissionMode, ReasoningEffort } from "../../core/types.ts";

export interface LoadConfigOptions {
  readonly env?: Record<string, string | undefined>;
  readonly harnessHomeDir?: string;
  readonly providerOverride?: string;
  readonly modelOverride?: string;
  readonly reasoningOverride?: string;
  readonly permissionModeOverride?: string;
}

export interface RawUserConfig {
  readonly provider?: string;
  readonly model?: string;
  readonly apiKey?: string;
  readonly reasoningEffort?: ReasoningEffort;
  readonly permissionMode?: PermissionMode;
  readonly contextWindowTokens?: number;
  readonly commandTimeoutMs?: number;
  readonly maxIterations?: number;
}

export interface UserConfigUpdates {
  readonly provider?: string;
  readonly model?: string;
  readonly apiKey?: string;
  readonly reasoningEffort?: ReasoningEffort;
  readonly permissionMode?: PermissionMode;
}
