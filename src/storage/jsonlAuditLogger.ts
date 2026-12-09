import fs from "node:fs/promises";
import path from "node:path";
import type { AuditLogEntry } from "../core/types.ts";
import type { AuditLogger } from "../runtime/contracts.ts";
import { computeRepoHash } from "./repoResolver.ts";
import type { JsonlAuditLoggerOptions } from "./types/jsonlAuditLogger.ts";

export type { JsonlAuditLoggerOptions } from "./types/jsonlAuditLogger.ts";

const SECRET_PATTERNS: readonly RegExp[] = [
  /AIza[0-9A-Za-z_-]{20,}/g,
  /Bearer\s+[A-Za-z0-9._-]+/gi,
  /(apiKey|api_key|GEMINI_API_KEY)=([^\s&"']+)/gi,
];

export function redactSecrets(input: string, explicitSecrets: readonly string[] = []): string {
  let output = input;
  for (const secret of explicitSecrets) {
    if (secret.length >= 6) {
      output = output.split(secret).join("[REDACTED]");
    }
  }

  for (const pattern of SECRET_PATTERNS) {
    output = output.replace(pattern, "[REDACTED]");
  }

  return output;
}

export class JsonlAuditLogger implements AuditLogger {
  private readonly logsRepoDir: string;
  private readonly secrets: readonly string[];

  constructor(options: JsonlAuditLoggerOptions) {
    this.logsRepoDir = path.join(options.harnessHomeDir, "logs", computeRepoHash(options.repoRoot));
    this.secrets = options.secretsToRedact ?? [];
  }

  async log(entry: AuditLogEntry): Promise<void> {
    await fs.mkdir(this.logsRepoDir, { recursive: true });
    const datePrefix = entry.timestamp.slice(0, 10) || new Date().toISOString().slice(0, 10);
    const logPath = path.join(this.logsRepoDir, `${datePrefix}.jsonl`);

    const sanitized: AuditLogEntry = {
      ...entry,
      summary: redactSecrets(entry.summary, this.secrets),
    };

    await fs.appendFile(logPath, `${JSON.stringify(sanitized)}\n`, "utf8");
  }
}
