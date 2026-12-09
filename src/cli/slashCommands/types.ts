import type { Session } from "../../core/types.ts";
import type { SessionStore } from "../../runtime/contracts.ts";

export interface SlashCommandContext {
  readonly session: Session;
  readonly provider?: string;
  readonly contextWindowTokens: number;
  readonly sessionStore: SessionStore;
  readonly stdout: NodeJS.WriteStream;
  readonly ask?: (question: string) => Promise<string>;
  readonly modelChoices?: readonly string[];
}

export interface SlashCommandResult {
  readonly handled: boolean;
  readonly exit?: boolean;
  readonly session: Session;
}
