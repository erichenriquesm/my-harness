import type { PermissionMode, ReasoningEffort } from "../../../core/types.ts";
import { MODEL_CHOICES_BY_PROVIDER, PERMISSION_MODES, REASONING_LEVELS, VALID_PERMISSION_MODES, VALID_REASONING } from "../catalog.ts";
import { selectFromList } from "../selection.ts";
import type { SlashCommandInput, SlashCommandResult, SlashCommandSessionUpdate } from "../types/index.ts";

export async function handleModel(input: SlashCommandInput): Promise<SlashCommandResult> {
  const { context } = input;
  let model = input.arg;
  if (model.length === 0) {
    const provider = context.provider ?? "gemini";
    const choices = context.modelChoices ?? MODEL_CHOICES_BY_PROVIDER.get(provider) ?? [];
    if (!context.ask) {
      context.stdout.write(`Current model: ${context.session.model}\n`);
      if (choices.length > 0) context.stdout.write(`Models for ${provider}: ${choices.join(", ")}\n`);
      return { handled: true, session: context.session };
    }
    const picked = await selectFromList({
      title: `Select model for ${provider}`,
      options: choices,
      current: context.session.model,
      stdout: context.stdout,
      ask: context.ask,
      allowCustom: true,
    });
    if (!picked) return { handled: true, session: context.session };
    model = picked;
  }
  await context.saveModel?.(model);
  return saveSessionValue(input, { model }, `Model switched to: ${model}\n`);
}

export async function handleReasoning(input: SlashCommandInput): Promise<SlashCommandResult> {
  const { context } = input;
  let reasoning = input.arg;
  if (reasoning.length === 0 && context.ask) {
    const picked = await selectFromList({
      title: "Select reasoning level",
      options: REASONING_LEVELS,
      current: context.session.reasoningEffort,
      stdout: context.stdout,
      ask: context.ask,
      allowCustom: false,
    });
    if (!picked) return { handled: true, session: context.session };
    reasoning = picked;
  }
  if (!VALID_REASONING.has(reasoning as ReasoningEffort)) {
    context.stdout.write(`Invalid reasoning level "${reasoning}". Choose off, low, medium, high, or auto.\nUsage: /reasoning <level>\n`);
    return { handled: true, session: context.session };
  }
  await context.saveReasoning?.(reasoning as ReasoningEffort);
  return saveSessionValue(input, { reasoningEffort: reasoning as ReasoningEffort }, `Reasoning set to: ${reasoning}\n`);
}

export async function handleMode(input: SlashCommandInput): Promise<SlashCommandResult> {
  const { context } = input;
  let mode = input.arg;
  if (mode.length === 0 && context.ask) {
    const picked = await selectFromList({
      title: "Select permission mode",
      options: PERMISSION_MODES,
      current: context.session.permissionMode ?? "ask",
      stdout: context.stdout,
      ask: context.ask,
      allowCustom: false,
    });
    if (!picked) return { handled: true, session: context.session };
    mode = picked;
  }
  if (!VALID_PERMISSION_MODES.has(mode as PermissionMode)) {
    context.stdout.write(`Invalid permission mode "${mode}". Choose ask, auto-edit, or autonomous.\nUsage: /mode <level>\n`);
    return { handled: true, session: context.session };
  }
  return saveSessionValue(input, { permissionMode: mode as PermissionMode }, `Permission mode set to: ${mode}\n`);
}

async function saveSessionValue(
  input: SlashCommandInput,
  update: SlashCommandSessionUpdate,
  message: string,
): Promise<SlashCommandResult> {
  const { context } = input;
  const session = { ...context.session, ...update };
  await context.sessionStore.save(session);
  context.stdout.write(message);
  return { handled: true, session };
}
