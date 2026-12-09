import os from "node:os";
import path from "node:path";
import { HARNESS_ERROR_CODE, MissingConfigError } from "../core/errors.ts";
import type { HarnessConfig, PermissionMode, ReasoningEffort } from "../core/types.ts";
import { parsePermissionMode, parsePositiveInt, parseReasoningEffort } from "./configParsing.ts";
import { apiKeyEnvironmentName, canonicalProvider, modelMatchesProvider } from "./providerCompatibility.ts";
import { readUserConfig, saveUserConfig } from "./userConfigStore.ts";
import type { LoadConfigOptions, RawUserConfig, UserConfigUpdates } from "./types/config.ts";
import type {
  ApiKeyResolutionInput,
  ModelResolutionInput,
  PermissionModeResolutionInput,
  ProviderResolutionInput,
  ReasoningResolutionInput,
} from "./types/resolution.ts";

export type { LoadConfigOptions, RawUserConfig, UserConfigUpdates } from "./types/config.ts";
export { readUserConfig, saveUserConfig } from "./userConfigStore.ts";

const DEFAULT_CONTEXT_WINDOW_TOKENS = 1_000_000;
const DEFAULT_COMMAND_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_ITERATIONS = 25;

export async function loadConfig(options: LoadConfigOptions = {}): Promise<HarnessConfig> {
  const env = options.env ?? process.env;
  const home = options.harnessHomeDir ?? path.join(os.homedir(), ".harness");
  const userConfig = await readUserConfig(home);
  const provider = resolveProvider({
    override: options.providerOverride,
    environmentValue: env.HARNESS_PROVIDER,
    savedValue: userConfig.provider,
  });
  const providerFamily = canonicalProvider(provider);
  const apiKey = resolveApiKey({ provider, providerFamily, environment: env, userConfig });
  const model = resolveModel({
    override: options.modelOverride,
    environmentValue: env.HARNESS_MODEL,
    provider,
    providerFamily,
    environment: env,
    userConfig,
  });

  return {
    provider,
    apiKey,
    model,
    reasoningEffort: resolveReasoning({
      override: options.reasoningOverride,
      environmentValue: env.HARNESS_REASONING,
      userConfig,
    }),
    permissionMode: resolvePermissionMode({
      override: options.permissionModeOverride,
      environmentValue: env.HARNESS_PERMISSION_MODE,
      userConfig,
    }),
    contextWindowTokens: parsePositiveInt(env.HARNESS_CONTEXT_WINDOW)
      ?? userConfig.contextWindowTokens ?? DEFAULT_CONTEXT_WINDOW_TOKENS,
    commandTimeoutMs: parsePositiveInt(env.HARNESS_COMMAND_TIMEOUT_MS)
      ?? userConfig.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS,
    maxIterations: parsePositiveInt(env.HARNESS_MAX_ITERATIONS)
      ?? userConfig.maxIterations ?? DEFAULT_MAX_ITERATIONS,
    harnessHomeDir: home,
  };
}

function resolveProvider(input: ProviderResolutionInput): string {
  const { override, environmentValue, savedValue } = input;
  return override?.trim().toLowerCase() || environmentValue?.trim().toLowerCase() || savedValue || "gemini";
}

function resolveApiKey(input: ApiKeyResolutionInput): string {
  const { provider, providerFamily, environment, userConfig } = input;
  const savedFamily = canonicalProvider(userConfig.provider || "gemini");
  const savedApiKey = providerFamily === savedFamily ? userConfig.apiKey : undefined;
  const variable = apiKeyEnvironmentName(provider);
  const apiKey = environment[variable]?.trim() || savedApiKey || "";
  if (apiKey) return apiKey;
  throw new MissingConfigError(
    HARNESS_ERROR_CODE.MISSING_API_KEY,
    `${variable} environment variable or apiKey in ~/.harness/config.json is required for provider "${provider}".`,
  );
}

function resolveModel(input: ModelResolutionInput): string {
  const { override, environmentValue, provider, providerFamily, environment, userConfig } = input;
  const customEndpoint = Boolean(environment[`${providerFamily.toUpperCase()}_BASE_URL`]?.trim());
  const compatible = (model: string) => customEndpoint || modelMatchesProvider(model, providerFamily);
  const modelOverride = override?.trim();
  if (modelOverride && !compatible(modelOverride)) throw invalidModelError(modelOverride, provider);
  const model = modelOverride || [environmentValue?.trim(), userConfig.model].find((item) => item && compatible(item)) || "";
  if (model) return model;
  throw new MissingConfigError(
    HARNESS_ERROR_CODE.MISSING_MODEL_CONFIG,
    `No compatible model is configured for provider "${provider}". Set HARNESS_MODEL, pass --model <id>, or set "model" in ~/.harness/config.json.`,
  );
}

function invalidModelError(model: string, provider: string): MissingConfigError {
  return new MissingConfigError(
    HARNESS_ERROR_CODE.MISSING_MODEL_CONFIG,
    `Model "${model}" does not match provider "${provider}". Set --provider and --model to a compatible pair.`,
  );
}

function resolveReasoning(input: ReasoningResolutionInput): ReasoningEffort {
  return parseReasoningEffort(input.override)
    ?? parseReasoningEffort(input.environmentValue)
    ?? input.userConfig.reasoningEffort
    ?? "auto";
}

function resolvePermissionMode(input: PermissionModeResolutionInput): PermissionMode {
  return parsePermissionMode(input.override)
    ?? parsePermissionMode(input.environmentValue)
    ?? input.userConfig.permissionMode
    ?? "ask";
}
