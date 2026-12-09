import type { HandleIdleInput } from "./types/index.ts";

export function handleIdleInput(input: HandleIdleInput): void {
  const { token, pageDistance, scroll, interrupt } = input;
  if (token.type === "pageUp") scroll(pageDistance);
  if (token.type === "pageDown") scroll(-pageDistance);
  if (token.type === "scrollUp") scroll(3);
  if (token.type === "scrollDown") scroll(-3);
  if (token.type === "sigint" || token.type === "eof") interrupt();
}
