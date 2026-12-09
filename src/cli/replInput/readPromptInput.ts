import type { ReadPromptInputOptions } from "./types/index.ts";
import { TtyPromptReader } from "./ttyPromptReader.ts";

export async function readTtyPromptInput(options: ReadPromptInputOptions): Promise<string | null> {
  return new TtyPromptReader(options).read();
}
