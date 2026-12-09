import type { KeyToken } from "../../replInput.ts";

export function handleIdleInput(
  token: KeyToken,
  pageDistance: number,
  scroll: (delta: number) => void,
  interrupt: () => void,
): void {
  if (token.type === "pageUp") scroll(pageDistance);
  if (token.type === "pageDown") scroll(-pageDistance);
  if (token.type === "scrollUp") scroll(3);
  if (token.type === "scrollDown") scroll(-3);
  if (token.type === "sigint" || token.type === "eof") interrupt();
}
