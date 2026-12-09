import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseUserConfig } from "./configParsing.ts";
import type { RawUserConfig, UserConfigUpdates } from "./types/config.ts";

export async function readUserConfig(harnessHomeDir?: string): Promise<RawUserConfig> {
  const filePath = configFilePath(harnessHomeDir);
  try {
    return parseUserConfig(await fs.readFile(filePath, "utf8"));
  } catch {
    return {};
  }
}

export async function saveUserConfig(
  updates: UserConfigUpdates,
  harnessHomeDir?: string,
): Promise<string> {
  const directory = harnessHomeDir ?? path.join(os.homedir(), ".harness");
  await fs.mkdir(directory, { recursive: true });
  const filePath = configFilePath(directory);
  const existing = await readExistingRecord(filePath);
  const next = applyUpdates(existing, updates);
  await fs.writeFile(filePath, `${JSON.stringify(next, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  return filePath;
}

function configFilePath(directory?: string): string {
  return path.join(directory ?? path.join(os.homedir(), ".harness"), "config.json");
}

async function readExistingRecord(filePath: string): Promise<Record<string, unknown>> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(filePath, "utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return { ...parsed };
  } catch {
    return {};
  }
}

function applyUpdates(
  existing: Record<string, unknown>,
  updates: UserConfigUpdates,
): Record<string, unknown> {
  const next = { ...existing };
  if (updates.provider !== undefined) next.provider = updates.provider.trim().toLowerCase();
  if (updates.model !== undefined) next.model = updates.model.trim();
  if (updates.apiKey !== undefined) next.apiKey = updates.apiKey.trim();
  if (updates.reasoningEffort !== undefined) next.reasoningEffort = updates.reasoningEffort;
  if (updates.permissionMode !== undefined) next.permissionMode = updates.permissionMode;
  return next;
}
