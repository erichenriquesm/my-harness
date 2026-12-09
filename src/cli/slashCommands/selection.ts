export async function selectFromList(
  title: string,
  options: readonly string[],
  current: string,
  stdout: NodeJS.WriteStream,
  ask: (question: string) => Promise<string>,
  allowCustom: boolean,
): Promise<string | null> {
  const useColor = !process.env.NO_COLOR;
  const paint = (code: string, text: string) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);

  stdout.write(`\n${paint("1;36", title)} ${paint("90", `(current: ${current}):`)}\n`);
  options.forEach((opt, idx) => {
    const marker = opt === current ? paint("32", " (current)") : "";
    stdout.write(`  ${paint("33", `${idx + 1}.`)} ${opt}${marker}\n`);
  });
  if (allowCustom) {
    stdout.write(`  ${paint("33", `${options.length + 1}.`)} ${paint("90", "Custom ID...")}\n`);
  }

  const maxChoice = allowCustom ? options.length + 1 : options.length;
  const answer = (await ask(paint("1;36", `Choose [1-${maxChoice}] (Enter to cancel): `))).trim();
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
    stdout.write("Invalid selection.\n");
    return null;
  }

  return allowCustom ? answer : null;
}
