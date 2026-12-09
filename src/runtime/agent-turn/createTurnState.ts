import type { Message, Session } from "../../core/types.ts";
import { buildSystemPrompt } from "../../core/systemPrompt.ts";
import type { RunAgentTurnDeps, RunAgentTurnInput } from "./types.ts";
import type { AgentTurnState } from "./types.ts";

export function createTurnState(
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
): AgentTurnState {
  const userMessage: Message = {
    id: deps.idGenerator.next(),
    role: "user",
    content: input.userPrompt,
    createdAt: deps.clock.now().toISOString(),
  };

  const session = initializeSession(input, deps, userMessage);
  return { session, finalText: "", truncated: false, sessionApprovedTools: new Set() };
}

function initializeSession(
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
  userMessage: Message,
): Session {
  const session = input.session;
  const messages = [...session.messages, userMessage];
  const updatedMessages = refreshSystemMessage(messages, session, input, deps);
  return { ...session, messages: updatedMessages, updatedAt: deps.clock.now().toISOString() };
}

export function refreshSystemMessage(
  messages: readonly Message[],
  session: Session,
  input: RunAgentTurnInput,
  deps: RunAgentTurnDeps,
): Message[] {
  const content = input.systemPromptOverride ?? buildSystemPrompt({
    repoRoot: session.repoRoot,
    plan: session.plan,
    gitBranch: input.gitBranch,
    permissionMode: session.permissionMode,
    projectInstructions: input.projectInstructions,
  });
  const first = messages[0];
  if (first?.role === "system") return [{ ...first, content }, ...messages.slice(1)];

  const systemMessage: Message = {
    id: deps.idGenerator.next(),
    role: "system",
    content,
    createdAt: deps.clock.now().toISOString(),
  };
  return [systemMessage, ...messages];
}
