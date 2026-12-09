import type { RunTuiOptions } from "./types/index.ts";
import { TuiSession } from "./tuiSession.ts";
export type { RunTuiOptions } from "./types/index.ts";

export async function runTui(options: RunTuiOptions): Promise<void> {
  await new TuiSession(options).run();
}
