import type { RawUserConfig } from "./config.ts";

export interface ProviderResolutionInput {
  readonly override?: string;
  readonly environmentValue?: string;
  readonly savedValue?: string;
}

export interface ApiKeyResolutionInput {
  readonly provider: string;
  readonly providerFamily: string;
  readonly environment: Record<string, string | undefined>;
  readonly userConfig: RawUserConfig;
}

export interface ModelResolutionInput {
  readonly override?: string;
  readonly environmentValue?: string;
  readonly provider: string;
  readonly providerFamily: string;
  readonly environment: Record<string, string | undefined>;
  readonly userConfig: RawUserConfig;
}

export interface ReasoningResolutionInput {
  readonly override?: string;
  readonly environmentValue?: string;
  readonly userConfig: RawUserConfig;
}

export interface PermissionModeResolutionInput {
  readonly override?: string;
  readonly environmentValue?: string;
  readonly userConfig: RawUserConfig;
}
