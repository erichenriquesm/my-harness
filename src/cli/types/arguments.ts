export interface ParsedArgs {
  readonly subcommand?: "config";
  readonly continueLatest: boolean;
  readonly resumeSessionId?: string;
  readonly providerOverride?: string;
  readonly modelOverride?: string;
  readonly apiKeyOverride?: string;
  readonly reasoningOverride?: string;
  readonly permissionModeOverride?: string;
  readonly nonInteractive: boolean;
  readonly noTui: boolean;
  readonly help: boolean;
  readonly prompt?: string;
}
