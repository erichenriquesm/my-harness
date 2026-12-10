import type { Session } from "../../../core/types.ts";
import { listRepoSessions } from "../../../runtime/sessionManager.ts";
import { selectFromList } from "../selection.ts";
import type { SlashCommandInput, SlashCommandResult, UpdateActiveAgentInput } from "../types/index.ts";

export async function handleAgents(input: SlashCommandInput): Promise<SlashCommandResult> {
  const { context } = input;
  const subagents = context.session.subagents ?? [];
  let target = input.arg;

  if (target.length === 0) {
    if (subagents.length === 0) {
      context.stdout.write("No subagents have been executed in this session.\n");
      return { handled: true, session: context.session };
    }
    const options = [
      "main (coordinator)",
      ...subagents.map((agent) => `${agent.id} · ${agent.agentName} [${agent.status}] (${agent.role})`),
    ];
    const currentLabel = context.session.activeAgentId
      ? (options.find((option) => option.startsWith(`${context.session.activeAgentId} `)) ?? "main (coordinator)")
      : "main (coordinator)";

    if (!context.ask) {
      for (const option of options) context.stdout.write(`  ${option}\n`);
      return { handled: true, session: context.session };
    }

    const picked = await selectFromList({
      title: "Switch active agent",
      options,
      current: currentLabel,
      stdout: context.stdout,
      ask: context.ask,
      allowCustom: false,
    });
    if (!picked) return { handled: true, session: context.session };
    target = picked.startsWith("main ") ? "main" : (picked.split(/\s+/)[0] ?? "");
  }

  if (target === "main") {
    return updateActiveAgent({ ...input, target: null }, "Switched focus to main coordinator.\n");
  }

  const found = subagents.find((agent) => agent.id === target || agent.agentName === target);
  if (!found) {
    const available = subagents.map((agent) => `${agent.id} (${agent.agentName})`).join(", ") || "none";
    context.stdout.write(`Subagent "${target}" not found. Available subagents: ${available}. Use /agents to list them.\n`);
    return { handled: true, session: context.session };
  }
  const session = { ...context.session, activeAgentId: found.id };
  await context.sessionStore.save(session);
  context.stdout.write(`Switched focus to agent:${found.agentName} (${found.id}) [${found.status}].\n`);
  if (found.summary) context.stdout.write(`Summary: ${found.summary.slice(0, 200)}\n`);
  return { handled: true, session };
}

export async function handleSessions(input: SlashCommandInput): Promise<SlashCommandResult> {
  const { context } = input;
  const sessions = await listRepoSessions(context.session.repoRoot, context.sessionStore);
  if (sessions.length === 0) {
    context.stdout.write("No saved sessions for this repository.\n");
    return { handled: true, session: context.session };
  }
  for (const session of sessions) {
    context.stdout.write(`  ${session.id}  (${session.model}, ${session.messageCount} msgs, ${session.updatedAt})\n`);
  }
  return { handled: true, session: context.session };
}

export async function handleResume(input: SlashCommandInput): Promise<SlashCommandResult> {
  const { context } = input;
  let targetId = input.arg;
  if (targetId.length === 0) {
    const selectedId = await selectSessionToResume(input);
    if (!selectedId) return { handled: true, session: context.session };
    targetId = selectedId;
  }

  const session = await context.sessionStore.findById(context.session.repoRoot, targetId);
  if (!session) {
    context.stdout.write(`Session "${targetId}" was not found in repository ${context.session.repoRoot}. Use /sessions to list saved sessions.\n`);
    return { handled: true, session: context.session };
  }
  context.stdout.write(`Resumed session ${session.id} (${session.messages.length} msgs, model: ${session.model}).\n`);
  return { handled: true, session };
}

async function selectSessionToResume(input: SlashCommandInput): Promise<string | undefined> {
  const { context } = input;
  const sessions = await listRepoSessions(context.session.repoRoot, context.sessionStore);
  if (sessions.length === 0) {
    context.stdout.write("No saved sessions for this repository.\n");
    return undefined;
  }
  if (!context.ask) {
    for (const session of sessions) {
      context.stdout.write(`  ${session.id}  (${session.model}, ${session.messageCount} msgs, ${session.updatedAt})\n`);
    }
    return undefined;
  }
  const labels = sessions.map((session) => `${session.id} (${session.model}, ${session.messageCount} msgs, ${session.updatedAt})`);
  const current = sessions.findIndex((session) => session.id === context.session.id);
  const currentLabel = current >= 0 ? (labels[current] ?? context.session.id) : context.session.id;
  const picked = await selectFromList({
    title: "Select session to resume",
    options: labels,
    current: currentLabel,
    stdout: context.stdout,
    ask: context.ask,
    allowCustom: false,
  });
  return picked?.split(/\s+/)[0];
}

async function updateActiveAgent(
  input: UpdateActiveAgentInput,
  message: string,
): Promise<SlashCommandResult> {
  const session: Session = { ...input.context.session, activeAgentId: input.target };
  await input.context.sessionStore.save(session);
  input.context.stdout.write(message);
  return { handled: true, session };
}
