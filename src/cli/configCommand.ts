import readlinePromises from "node:readline/promises";
import type { PermissionMode, ReasoningEffort } from "../core/types.ts";
import { readUserConfig, saveUserConfig } from "../config/loadConfig.ts";
import type { ParsedArgs } from "./arguments.ts";

type ConfigCommandArgs = Pick<
  ParsedArgs,
  "providerOverride" | "modelOverride" | "apiKeyOverride" | "reasoningOverride" | "permissionModeOverride"
>;

export async function runConfigCommand(
  args: ConfigCommandArgs,
  env: Record<string, string | undefined>,
): Promise<number> {
  if (hasConfigOverrides(args)) return await saveConfigOverrides(args, env.HARNESS_HOME);
  return await promptForConfig(env.HARNESS_HOME);
}

function hasConfigOverrides(args: ConfigCommandArgs): boolean {
  return args.providerOverride !== undefined
    || args.modelOverride !== undefined
    || args.apiKeyOverride !== undefined
    || args.reasoningOverride !== undefined
    || args.permissionModeOverride !== undefined;
}

async function saveConfigOverrides(args: ConfigCommandArgs, home?: string): Promise<number> {
  const configPath = await saveUserConfig(
    {
      provider: args.providerOverride,
      model: args.modelOverride,
      apiKey: args.apiKeyOverride,
      reasoningEffort: args.reasoningOverride as ReasoningEffort | undefined,
      permissionMode: args.permissionModeOverride as PermissionMode | undefined,
    },
    home,
  );
  process.stdout.write(`Saved global config to ${configPath}\n`);
  return 0;
}

async function promptForConfig(home?: string): Promise<number> {
  const current = await readUserConfig(home);
  const maskedKey = current.apiKey
    ? `${current.apiKey.slice(0, 4)}...${current.apiKey.slice(-4)}`
    : "(not set)";

  if (!process.stdin.isTTY) {
    process.stdout.write(
      `provider: ${current.provider ?? "gemini"}\nmodel: ${current.model ?? "(not set)"}\napiKey: ${maskedKey}\n`,
    );
    return 0;
  }

  return await promptInteractiveConfig(current, maskedKey, home);
}

async function promptInteractiveConfig(
  current: Awaited<ReturnType<typeof readUserConfig>>,
  maskedKey: string,
  home?: string,
): Promise<number> {
  const rl = readlinePromises.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const providerInput = (await rl.question(`Provider [gemini/anthropic/openai] (${current.provider ?? "gemini"}): `)).trim();
    const provider = providerInput || current.provider || "gemini";
    const defaultModel = getDefaultModel(provider);
    const modelInput = (await rl.question(`Model (${current.model ?? defaultModel}): `)).trim();
    const model = modelInput || current.model || defaultModel;
    const apiKeyInput = (await rl.question(`API Key (${maskedKey}, Enter to keep): `)).trim();
    const configPath = await saveUserConfig({ provider, model, ...(apiKeyInput ? { apiKey: apiKeyInput } : {}) }, home);
    process.stdout.write(`Saved global config to ${configPath}\n`);
    return 0;
  } finally {
    rl.close();
  }
}

function getDefaultModel(provider: string): string {
  if (provider === "anthropic" || provider === "claude") return "claude-sonnet-4-20250514";
  if (provider === "openai" || provider === "gpt") return "gpt-4o";
  return "gemini-3.5-flash-lite";
}
