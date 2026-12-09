import type { PermissionMode, ReasoningEffort, Session } from "../../core/types.ts";
import { listRepoSessions } from "../../runtime/sessionManager.ts";
import {
  MODEL_CHOICES_BY_PROVIDER,
  PERMISSION_MODES,
  REASONING_LEVELS,
  SLASH_COMMANDS,
  VALID_PERMISSION_MODES,
  VALID_REASONING,
  isLikelyFilePath,
} from "./catalog.ts";
import { selectFromList } from "./selection.ts";
import type { SlashCommandContext, SlashCommandResult } from "./types.ts";

export async function handleSlashCommand(
  input: string,
  ctx: SlashCommandContext,
): Promise<SlashCommandResult> {
  const trimmed = input.trim();
  if (!trimmed.startsWith("/")) {
    return { handled: false, session: ctx.session };
  }

  const [cmd, ...rest] = trimmed.split(/\s+/);
  if (cmd && isLikelyFilePath(cmd)) {
    return { handled: false, session: ctx.session };
  }
  const arg = rest.join(" ").trim();

  if (cmd === "/exit" || cmd === "/quit") {
    return { handled: true, exit: true, session: ctx.session };
  }

  if (cmd === "/help" || trimmed === "/") {
    ctx.stdout.write("\nAvailable commands:\n");
    for (const item of SLASH_COMMANDS) {
      ctx.stdout.write(`  ${item.usage.padEnd(22)} ${item.description}\n`);
    }
    ctx.stdout.write("\n");
    return { handled: true, session: ctx.session };
  }

  if (cmd === "/clear") {
    const cleared: Session = { ...ctx.session, messages: [] };
    await ctx.sessionStore.save(cleared);
    ctx.stdout.write("Session conversation cleared.\n");
    return { handled: true, session: cleared };
  }

  if (cmd === "/plan") {
    if (!ctx.session.plan || ctx.session.plan.items.length === 0) {
      ctx.stdout.write("No active task plan.\n");
      return { handled: true, session: ctx.session };
    }
    for (const item of ctx.session.plan.items) {
      ctx.stdout.write(`  [${item.status}] ${item.id}. ${item.title}\n`);
    }
    return { handled: true, session: ctx.session };
  }

  if (cmd === "/back") {
    const updated: Session = { ...ctx.session, activeAgentId: null };
    await ctx.sessionStore.save(updated);
    ctx.stdout.write("Switched focus back to main coordinator.\n");
    return { handled: true, session: updated };
  }

  if (cmd === "/agents" || cmd === "/agent") {
    const subagents = ctx.session.subagents ?? [];
    let target = arg;

    if (target.length === 0) {
      if (subagents.length === 0) {
        ctx.stdout.write("No subagents have been executed in this session.\n");
        return { handled: true, session: ctx.session };
      }
      const options = [
        "main (coordinator)",
        ...subagents.map((s) => `${s.id} · ${s.agentName} [${s.status}] (${s.role})`),
      ];
      const currentLabel = ctx.session.activeAgentId
        ? (options.find((o) => o.startsWith(`${ctx.session.activeAgentId} `)) ?? "main (coordinator)")
        : "main (coordinator)";

      if (!ctx.ask) {
        for (const opt of options) {
          ctx.stdout.write(`  ${opt}\n`);
        }
        return { handled: true, session: ctx.session };
      }

      const picked = await selectFromList("Switch active agent", options, currentLabel, ctx.stdout, ctx.ask, false);
      if (!picked) {
        return { handled: true, session: ctx.session };
      }
      target = picked.startsWith("main ") ? "main" : (picked.split(/\s+/)[0] ?? "");
    }

    if (target === "main") {
      const updated: Session = { ...ctx.session, activeAgentId: null };
      await ctx.sessionStore.save(updated);
      ctx.stdout.write("Switched focus to main coordinator.\n");
      return { handled: true, session: updated };
    }

    const found = subagents.find((s) => s.id === target || s.agentName === target);
    if (!found) {
      ctx.stdout.write(`Subagent "${target}" not found.\n`);
      return { handled: true, session: ctx.session };
    }

    const updated: Session = { ...ctx.session, activeAgentId: found.id };
    await ctx.sessionStore.save(updated);
    ctx.stdout.write(`Switched focus to agent:${found.agentName} (${found.id}) [${found.status}].\n`);
    if (found.summary) {
      ctx.stdout.write(`Summary: ${found.summary.slice(0, 200)}\n`);
    }
    return { handled: true, session: updated };
  }

  if (cmd === "/sessions") {
    const list = await listRepoSessions(ctx.session.repoRoot, ctx.sessionStore);
    if (list.length === 0) {
      ctx.stdout.write("No saved sessions for this repository.\n");
      return { handled: true, session: ctx.session };
    }
    for (const item of list) {
      ctx.stdout.write(`  ${item.id}  (${item.model}, ${item.messageCount} msgs, ${item.updatedAt})\n`);
    }
    return { handled: true, session: ctx.session };
  }

  if (cmd === "/resume") {
    let targetId = arg;
    if (targetId.length === 0) {
      const list = await listRepoSessions(ctx.session.repoRoot, ctx.sessionStore);
      if (list.length === 0) {
        ctx.stdout.write("No saved sessions for this repository.\n");
        return { handled: true, session: ctx.session };
      }
      if (!ctx.ask) {
        for (const item of list) {
          ctx.stdout.write(`  ${item.id}  (${item.model}, ${item.messageCount} msgs, ${item.updatedAt})\n`);
        }
        return { handled: true, session: ctx.session };
      }
      const labels = list.map((item) => `${item.id} (${item.model}, ${item.messageCount} msgs, ${item.updatedAt})`);
      const currentIdx = list.findIndex((item) => item.id === ctx.session.id);
      const currentLabel = currentIdx >= 0 ? (labels[currentIdx] ?? ctx.session.id) : ctx.session.id;
      const picked = await selectFromList("Select session to resume", labels, currentLabel, ctx.stdout, ctx.ask, false);
      if (!picked) {
        return { handled: true, session: ctx.session };
      }
      targetId = picked.split(/\s+/)[0] ?? "";
    }

    const loaded = await ctx.sessionStore.findById(ctx.session.repoRoot, targetId);
    if (!loaded) {
      ctx.stdout.write(`Session "${targetId}" not found.\n`);
      return { handled: true, session: ctx.session };
    }
    ctx.stdout.write(`Resumed session ${loaded.id} (${loaded.messages.length} msgs, model: ${loaded.model}).\n`);
    return { handled: true, session: loaded };
  }

  if (cmd === "/status") {
    const pct = ctx.contextWindowTokens > 0
      ? ((ctx.session.tokenUsage.lastPromptTokens / ctx.contextWindowTokens) * 100).toFixed(1)
      : "0.0";
    ctx.stdout.write(
      [
        `Session:   ${ctx.session.id}`,
        `Repo:      ${ctx.session.repoRoot}`,
        `Model:     ${ctx.session.model}`,
        `Reasoning: ${ctx.session.reasoningEffort}`,
        `Mode:      ${ctx.session.permissionMode ?? "ask"}`,
        `Tokens:    ${ctx.session.tokenUsage.totalTokens} total (last prompt: ${ctx.session.tokenUsage.lastPromptTokens} / ${ctx.contextWindowTokens}, ${pct}%)`,
        "",
      ].join("\n"),
    );
    return { handled: true, session: ctx.session };
  }

  if (cmd === "/model") {
    let selectedModel = arg;
    if (selectedModel.length === 0) {
      const provider = ctx.provider ?? "gemini";
      const choices = ctx.modelChoices ?? MODEL_CHOICES_BY_PROVIDER.get(provider) ?? [];
      if (!ctx.ask) {
        ctx.stdout.write(`Current model: ${ctx.session.model}\n`);
        if (choices.length > 0) {
          ctx.stdout.write(`Models for ${provider}: ${choices.join(", ")}\n`);
        }
        return { handled: true, session: ctx.session };
      }
      const picked = await selectFromList(
        `Select model for ${provider}`,
        choices,
        ctx.session.model,
        ctx.stdout,
        ctx.ask,
        true,
      );
      if (!picked) {
        return { handled: true, session: ctx.session };
      }
      selectedModel = picked;
    }

    const updated: Session = { ...ctx.session, model: selectedModel };
    await ctx.sessionStore.save(updated);
    ctx.stdout.write(`Model switched to: ${selectedModel}\n`);
    return { handled: true, session: updated };
  }

  if (cmd === "/reasoning") {
    let selectedLevel = arg;
    if (selectedLevel.length === 0 && ctx.ask) {
      const picked = await selectFromList(
        "Select reasoning level",
        REASONING_LEVELS,
        ctx.session.reasoningEffort,
        ctx.stdout,
        ctx.ask,
        false,
      );
      if (!picked) {
        return { handled: true, session: ctx.session };
      }
      selectedLevel = picked;
    }

    if (!VALID_REASONING.has(selectedLevel as ReasoningEffort)) {
      ctx.stdout.write("Usage: /reasoning <off|low|medium|high|auto>\n");
      return { handled: true, session: ctx.session };
    }
    const updated: Session = { ...ctx.session, reasoningEffort: selectedLevel as ReasoningEffort };
    await ctx.sessionStore.save(updated);
    ctx.stdout.write(`Reasoning set to: ${selectedLevel}\n`);
    return { handled: true, session: updated };
  }

  if (cmd === "/mode") {
    let selectedMode = arg;
    if (selectedMode.length === 0 && ctx.ask) {
      const currentMode = ctx.session.permissionMode ?? "ask";
      const picked = await selectFromList(
        "Select permission mode",
        PERMISSION_MODES,
        currentMode,
        ctx.stdout,
        ctx.ask,
        false,
      );
      if (!picked) {
        return { handled: true, session: ctx.session };
      }
      selectedMode = picked;
    }

    if (!VALID_PERMISSION_MODES.has(selectedMode as PermissionMode)) {
      ctx.stdout.write("Usage: /mode <ask|auto-edit|autonomous>\n");
      return { handled: true, session: ctx.session };
    }
    const updated: Session = { ...ctx.session, permissionMode: selectedMode as PermissionMode };
    await ctx.sessionStore.save(updated);
    ctx.stdout.write(`Permission mode set to: ${selectedMode}\n`);
    return { handled: true, session: updated };
  }

  ctx.stdout.write(`Unknown command: ${cmd}. Type /help for available commands.\n`);
  return { handled: true, session: ctx.session };
}
