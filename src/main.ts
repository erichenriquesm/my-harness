#!/usr/bin/env bun
import { runCli } from "./cli/runCli.ts";

export { runCli };
export type { RunCliOverrides } from "./cli/runtimeTypes.ts";

if (import.meta.main) {
  runCli(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error) => {
      const msg = error instanceof Error ? error.message : String(error);
      process.stderr.write(`[error] ${msg}\n`);
      process.exit(1);
    });
}
