import os from "node:os";
import path from "node:path";
import { MissingConfigError } from "../core/errors.ts";
import type { HarnessConfig, PermissionMode, ReasoningEffort } from "../core/types.ts";
import { parsePermissionMode, parsePositiveInt, parseReasoningEffort } from "./configParsing.ts";
import { apiKeyEnvironmentName, canonicalProvider, modelMatchesProvider } from "./providerCompatibility.ts";
import { readUserConfig, saveUserConfig } from "./userConfigStore.ts";
import type { LoadConfigOptions, RawUserConfig, UserConfigUpdates } from "./configTypes.ts";

export type { LoadConfigOptions, RawUserConfig, UserConfigUpdates } from "./configTypes.ts";
export { readUserConfig, saveUserConfig } from "./userConfigStore.ts";

const DEFAULT_CONTEXT_WINDOW_TOKENS = 1_000_000;
const DEFAULT_COMMAND_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_ITERATIONS = 25;

export async function loadConfig(options: LoadConfigOptions = {}): Promise<HarnessConfig> {
  const env = options.env ?? process.env;
  const home = options.harnessHomeDir ?? path.join(os.homedir(), ".harness");
  const userConfig = await readUserConfig(home);
  const provider = resolveProvider(options.providerOverride, env.HARNESS_PROVIDER, userConfig.provider);
  const providerFamily = canonicalProvider(provider);
  const apiKey = resolveApiKey(provider, providerFamily, env, userConfig);
  const model = resolveModel(options.modelOverride, env.HARNESS_MODEL, provider, providerFamily, env, userConfig);

  return {
    provider,
    apiKey,
    model,
    reasoningEffort: resolveReasoning(options.reasoningOverride, env.HARNESS_REASONING, userConfig),
    permissionMode: resolvePermissionMode(options.permissionModeOverride, env.HARNESS_PERMISSION_MODE, userConfig),
    contextWindowTokens: parsePositiveInt(env.HARNESS_CONTEXT_WINDOW)
      ?? userConfig.contextWindowTokens ?? DEFAULT_CONTEXT_WINDOW_TOKENS,
    commandTimeoutMs: parsePositiveInt(env.HARNESS_COMMAND_TIMEOUT_MS)
      ?? userConfig.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS,
    maxIterations: parsePositiveInt(env.HARNESS_MAX_ITERATIONS)
      ?? userConfig.maxIterations ?? DEFAULT_MAX_ITERATIONS,
    harnessHomeDir: home,
  };
}

function resolveProvider(override: string | undefined, envValue: string | undefined, saved: string | undefined): string {
  return override?.trim().toLowerCase() || envValue?.trim().toLowerCase() || saved || "gemini";
}

function resolveApiKey(
  provider: string,
  providerFamily: string,
  env: Record<string, string | undefined>,
  userConfig: RawUserConfig,
): string {
  const savedFamily = canonicalProvider(userConfig.provider || "gemini");
  const savedApiKey = providerFamily === savedFamily ? userConfig.apiKey : undefined;
  const variable = apiKeyEnvironmentName(provider);
  const apiKey = env[variable]?.trim() || savedApiKey || "";
  if (apiKey) return apiKey;
  throw new MissingConfigError(
    "MISSING_API_KEY",
    `${variable} environment variable or apiKey in ~/.harness/config.json is required for provider "${provider}".`,
  );
}

function resolveModel(
  override: string | undefined,
  envValue: string | undefined,
  provider: string,
  providerFamily: string,
  env: Record<string, string | undefined>,
  userConfig: RawUserConfig,
): string {
  const customEndpoint = Boolean(env[`${providerFamily.toUpperCase()}_BASE_URL`]?.trim());
  const compatible = (model: string) => customEndpoint || modelMatchesProvider(model, providerFamily);
  const modelOverride = override?.trim();
  if (modelOverride && !compatible(modelOverride)) throw invalidModelError(modelOverride, provider);
  const model = modelOverride || [envValue?.trim(), userConfig.model].find((item) => item && compatible(item)) || "";
  if (model) return model;
  throw new MissingConfigError(
    "MISSING_MODEL_CONFIG",
    `No compatible model is configured for provider "${provider}". Set HARNESS_MODEL, pass --model <id>, or set "model" in ~/.harness/config.json.`,
  );
}

function invalidModelError(model: string, provider: string): MissingConfigError {
  return new MissingConfigError(
    "MISSING_MODEL_CONFIG",
    `Model "${model}" does not match provider "${provider}". Set --provider and --model to a compatible pair.`,
  );
}

function resolveReasoning(
  override: string | undefined,
  envValue: string | undefined,
  saved: RawUserConfig,
): ReasoningEffort {
  return parseReasoningEffort(override) ?? parseReasoningEffort(envValue) ?? saved.reasoningEffort ?? "auto";
}

function resolvePermissionMode(
  override: string | undefined,
  envValue: string | undefined,
  saved: RawUserConfig,
): PermissionMode {
  return parsePermissionMode(override) ?? parsePermissionMode(envValue) ?? saved.permissionMode ?? "ask";
}
