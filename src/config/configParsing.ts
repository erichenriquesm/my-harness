import type { PermissionMode, ReasoningEffort } from "../core/types.ts";
import type { RawUserConfig } from "./types/config.ts";

const VALID_REASONING = new Set<ReasoningEffort>(["off", "low", "medium", "high", "auto"]);
const VALID_PERMISSION_MODES = new Set<PermissionMode>(["ask", "auto-edit", "autonomous"]);

export function parseUserConfig(raw: string): RawUserConfig {
  const value: unknown = JSON.parse(raw);
  if (!isRecord(value)) return {};
  return {
    provider: stringValue(value.provider, true),
    model: stringValue(value.model),
    apiKey: stringValue(value.apiKey),
    reasoningEffort: parseReasoningEffort(value.reasoningEffort),
    permissionMode: parsePermissionMode(value.permissionMode),
    contextWindowTokens: parsePositiveInt(value.contextWindowTokens),
    commandTimeoutMs: parsePositiveInt(value.commandTimeoutMs),
    maxIterations: parsePositiveInt(value.maxIterations),
  };
}

export function parseReasoningEffort(value: unknown): ReasoningEffort | undefined {
  if (typeof value !== "string") return undefined;
  return VALID_REASONING.has(value as ReasoningEffort) ? (value as ReasoningEffort) : undefined;
}

export function parsePermissionMode(value: unknown): PermissionMode | undefined {
  if (typeof value !== "string") return undefined;
  return VALID_PERMISSION_MODES.has(value as PermissionMode) ? (value as PermissionMode) : undefined;
}

export function parsePositiveInt(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return undefined;
  const parsed = Number.parseInt(value.trim(), 10);
  return parsed > 0 ? parsed : undefined;
}

function stringValue(value: unknown, lowercase = false): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return lowercase ? normalized.toLowerCase() : normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
