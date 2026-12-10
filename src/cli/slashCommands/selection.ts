import { SGR_BOLD_CYAN, SGR_DIM, SGR_GREEN, SGR_YELLOW, styleText } from "../terminalSequences.ts";
import type { SelectFromListInput } from "./types/index.ts";

export async function selectFromList(input: SelectFromListInput): Promise<string | null> {
  const { title, options, current, stdout, ask, allowCustom } = input;
  const useColor = !process.env.NO_COLOR;
  const paint = (code: string, text: string) => (useColor ? styleText(code, text) : text);

  stdout.write(`\n${paint(SGR_BOLD_CYAN, title)} ${paint(SGR_DIM, `(current: ${current}):`)}\n`);
  options.forEach((opt, idx) => {
    const marker = opt === current ? paint(SGR_GREEN, " (current)") : "";
    stdout.write(`  ${paint(SGR_YELLOW, `${idx + 1}.`)} ${opt}${marker}\n`);
  });
  if (allowCustom) {
    stdout.write(`  ${paint(SGR_YELLOW, `${options.length + 1}.`)} ${paint(SGR_DIM, "Custom ID...")}\n`);
  }

  const maxChoice = allowCustom ? options.length + 1 : options.length;
  const answer = (await ask(paint(SGR_BOLD_CYAN, `Choose [1-${maxChoice}] (Enter to cancel): `))).trim();
  if (answer.length === 0) {
    stdout.write("Cancelled.\n");
    return null;
  }

  if (/^\d+$/.test(answer)) {
    const index = Number.parseInt(answer, 10) - 1;
    if (index >= 0 && index < options.length) {
      return options[index] ?? null;
    }
    if (allowCustom && index === options.length) {
      const custom = (await ask("Enter model ID: ")).trim();
      return custom.length > 0 ? custom : null;
    }
    stdout.write(`Invalid selection "${answer}". Enter a number from 1 to ${maxChoice}, or press Enter to cancel.\n`);
    return null;
  }

  return allowCustom ? answer : null;
}
