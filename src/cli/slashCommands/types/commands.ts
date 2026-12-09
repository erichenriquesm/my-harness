import type { ReasoningEffort, Session } from "../../../core/types.ts";
import type { SessionStore } from "../../../runtime/contracts.ts";

export interface SlashCommandContext {
  readonly session: Session;
  readonly provider?: string;
  readonly contextWindowTokens: number;
  readonly sessionStore: SessionStore;
  readonly stdout: NodeJS.WriteStream;
  readonly ask?: (question: string) => Promise<string>;
  readonly modelChoices?: readonly string[];
  readonly saveModel?: (model: string) => Promise<void>;
  readonly saveReasoning?: (reasoningEffort: ReasoningEffort) => Promise<void>;
}

export interface SlashCommandResult {
  readonly handled: boolean;
  readonly exit?: boolean;
  readonly session: Session;
}

export interface SlashCommandInfo {
  readonly name: string;
  readonly usage: string;
  readonly description: string;
}

export interface SelectFromListInput {
  readonly title: string;
  readonly options: readonly string[];
  readonly current: string;
  readonly stdout: NodeJS.WriteStream;
  readonly ask: (question: string) => Promise<string>;
  readonly allowCustom: boolean;
}

export interface SlashCommandInput {
  readonly command: string;
  readonly arg: string;
  readonly context: SlashCommandContext;
}

export type SlashCommandHandler = (input: SlashCommandInput) => Promise<SlashCommandResult>;

export type SlashCommandSessionUpdate = Partial<Pick<Session, "model" | "reasoningEffort" | "permissionMode">>;

export type UpdateActiveAgentInput = SlashCommandInput & { readonly target: string | null };
