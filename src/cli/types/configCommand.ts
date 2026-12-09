import type { ParsedArgs } from "./arguments.ts";

export type ConfigCommandArgs = Pick<
  ParsedArgs,
  "providerOverride" | "modelOverride" | "apiKeyOverride" | "reasoningOverride" | "permissionModeOverride"
>;
