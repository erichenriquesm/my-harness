export interface JsonlAuditLoggerOptions {
  readonly harnessHomeDir: string;
  readonly repoRoot: string;
  readonly secretsToRedact?: readonly string[];
}
