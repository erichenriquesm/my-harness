import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { MissingConfigError } from "../core/errors.ts";
import type { HarnessConfig, PermissionMode, ReasoningEffort } from "../core/types.ts";

const VALID_REASONING = new Set<ReasoningEffort>(["off", "low", "medium", "high", "auto"]);
const VALID_PERMISSION_MODES = new Set<PermissionMode>(["ask", "auto-edit", "autonomous"]);
const DEFAULT_CONTEXT_WINDOW_TOKENS = 1_000_000;
const DEFAULT_COMMAND_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_ITERATIONS = 25;

const PROVIDER_API_KEY_ENV = new Map<string, string>([
  ["gemini", "GEMINI_API_KEY"],
  ["anthropic", "ANTHROPIC_API_KEY"],
  ["claude", "ANTHROPIC_API_KEY"],
  ["openai", "OPENAI_API_KEY"],
  ["gpt", "OPENAI_API_KEY"],
]);

function canonicalProvider(provider: string): string {
  if (provider === "claude") return "anthropic";
  if (provider === "gpt") return "openai";
  return provider;
}

function modelMatchesProvider(model: string, provider: string): boolean {
  if (/^(?:models\/)?gemini-/i.test(model)) return provider === "gemini";
  if (/^claude-/i.test(model)) return provider === "anthropic";
  if (/^(?:gpt-|o[134](?:-|$))/i.test(model)) return provider === "openai";
  return true;
}

export interface LoadConfigOptions {
  readonly env?: Record<string, string | undefined>;
  readonly harnessHomeDir?: string;
  readonly providerOverride?: string;
  readonly modelOverride?: string;
  readonly reasoningOverride?: string;
  readonly permissionModeOverride?: string;
}

interface RawUserConfig {
  readonly provider?: string;
  readonly model?: string;
  readonly apiKey?: string;
  readonly reasoningEffort?: ReasoningEffort;
  readonly permissionMode?: PermissionMode;
  readonly contextWindowTokens?: number;
  readonly commandTimeoutMs?: number;
  readonly maxIterations?: number;
}

function parseReasoningEffort(value: unknown): ReasoningEffort | undefined {
  if (typeof value !== "string") return undefined;
  return VALID_REASONING.has(value as ReasoningEffort) ? (value as ReasoningEffort) : undefined;
}

function parsePermissionMode(value: unknown): PermissionMode | undefined {
  if (typeof value !== "string") return undefined;
  return VALID_PERMISSION_MODES.has(value as PermissionMode) ? (value as PermissionMode) : undefined;
}

function parsePositiveInt(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return parsed > 0 ? parsed : undefined;
  }
  return undefined;
}

async function readUserConfigFile(configPath: string): Promise<RawUserConfig> {
  try {
    const raw = await fs.readFile(configPath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const record = parsed as Record<string, unknown>;
    return {
      provider: typeof record.provider === "string" ? record.provider.trim().toLowerCase() : undefined,
      model: typeof record.model === "string" ? record.model.trim() : undefined,
      apiKey: typeof record.apiKey === "string" ? record.apiKey.trim() : undefined,
      reasoningEffort: parseReasoningEffort(record.reasoningEffort),
      permissionMode: parsePermissionMode(record.permissionMode),
      contextWindowTokens: parsePositiveInt(record.contextWindowTokens),
      commandTimeoutMs: parsePositiveInt(record.commandTimeoutMs),
      maxIterations: parsePositiveInt(record.maxIterations),
    };
  } catch {
    return {};
  }
}

export interface UserConfigUpdates {
  readonly provider?: string;
  readonly model?: string;
  readonly apiKey?: string;
  readonly reasoningEffort?: ReasoningEffort;
  readonly permissionMode?: PermissionMode;
}

export async function readUserConfig(harnessHomeDir?: string): Promise<RawUserConfig> {
  const dir = harnessHomeDir ?? path.join(os.homedir(), ".harness");
  return readUserConfigFile(path.join(dir, "config.json"));
}

export async function saveUserConfig(
  updates: UserConfigUpdates,
  harnessHomeDir?: string,
): Promise<string> {
  const dir = harnessHomeDir ?? path.join(os.homedir(), ".harness");
  await fs.mkdir(dir, { recursive: true });
  const configPath = path.join(dir, "config.json");

  let existing: Record<string, unknown> = {};
  try {
    const raw = await fs.readFile(configPath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      existing = { ...(parsed as Record<string, unknown>) };
    }
  } catch {
    // Start with empty config if missing or invalid
  }

  if (updates.provider !== undefined) existing.provider = updates.provider.trim().toLowerCase();
  if (updates.model !== undefined) existing.model = updates.model.trim();
  if (updates.apiKey !== undefined) existing.apiKey = updates.apiKey.trim();
  if (updates.reasoningEffort !== undefined) existing.reasoningEffort = updates.reasoningEffort;
  if (updates.permissionMode !== undefined) existing.permissionMode = updates.permissionMode;

  await fs.writeFile(configPath, `${JSON.stringify(existing, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  return configPath;
}

export async function loadConfig(options: LoadConfigOptions = {}): Promise<HarnessConfig> {
  const env = options.env ?? process.env;
  const harnessHomeDir = options.harnessHomeDir ?? path.join(os.homedir(), ".harness");
  const userConfig = await readUserConfigFile(path.join(harnessHomeDir, "config.json"));

  const provider =
    options.providerOverride?.trim().toLowerCase() ||
    env.HARNESS_PROVIDER?.trim().toLowerCase() ||
    userConfig.provider ||
    "gemini";

  const providerFamily = canonicalProvider(provider);
  const savedProviderFamily = canonicalProvider(userConfig.provider || "gemini");
  const savedApiKey = providerFamily === savedProviderFamily ? userConfig.apiKey : undefined;
  const apiKeyEnvName = PROVIDER_API_KEY_ENV.get(provider) ?? `${provider.toUpperCase()}_API_KEY`;
  const apiKey = env[apiKeyEnvName]?.trim() || savedApiKey || "";
  if (apiKey.length === 0) {
    throw new MissingConfigError(
      "MISSING_API_KEY",
      `${apiKeyEnvName} environment variable or apiKey in ~/.harness/config.json is required for provider "${provider}".`,
    );
  }

  const modelOverride = options.modelOverride?.trim();
  const envModel = env.HARNESS_MODEL?.trim();
  const hasCustomEndpoint = Boolean(env[`${providerFamily.toUpperCase()}_BASE_URL`]?.trim());
  const isCompatible = (model: string): boolean => hasCustomEndpoint || modelMatchesProvider(model, providerFamily);
  if (modelOverride && !isCompatible(modelOverride)) {
    throw new MissingConfigError(
      "MISSING_MODEL_CONFIG",
      `Model "${modelOverride}" does not match provider "${provider}". Set --provider and --model to a compatible pair.`,
    );
  }

  const model = modelOverride || [envModel, userConfig.model].find((candidate) => candidate && isCompatible(candidate)) || "";

  if (model.length === 0) {
    throw new MissingConfigError(
      "MISSING_MODEL_CONFIG",
      `No compatible model is configured for provider "${provider}". Set HARNESS_MODEL, pass --model <id>, or set "model" in ~/.harness/config.json.`,
    );
  }

  const reasoningEffort =
    parseReasoningEffort(options.reasoningOverride) ??
    parseReasoningEffort(env.HARNESS_REASONING) ??
    userConfig.reasoningEffort ??
    "auto";

  const permissionMode =
    parsePermissionMode(options.permissionModeOverride) ??
    parsePermissionMode(env.HARNESS_PERMISSION_MODE) ??
    userConfig.permissionMode ??
    "ask";

  const contextWindowTokens =
    parsePositiveInt(env.HARNESS_CONTEXT_WINDOW) ??
    userConfig.contextWindowTokens ??
    DEFAULT_CONTEXT_WINDOW_TOKENS;

  const commandTimeoutMs =
    parsePositiveInt(env.HARNESS_COMMAND_TIMEOUT_MS) ??
    userConfig.commandTimeoutMs ??
    DEFAULT_COMMAND_TIMEOUT_MS;

  const maxIterations =
    parsePositiveInt(env.HARNESS_MAX_ITERATIONS) ??
    userConfig.maxIterations ??
    DEFAULT_MAX_ITERATIONS;

  return {
    provider,
    apiKey,
    model,
    reasoningEffort,
    permissionMode,
    contextWindowTokens,
    commandTimeoutMs,
    maxIterations,
    harnessHomeDir,
  };
}
