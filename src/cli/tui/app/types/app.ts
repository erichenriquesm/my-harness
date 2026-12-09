import type { StatusState } from "../../model.ts";
import type { KeyToken } from "../../../replInput.ts";

export type ApprovalDecision = "approve" | "approve_session" | "deny";

export interface TuiAppOptions {
  readonly stdin?: NodeJS.ReadStream;
  readonly stdout?: NodeJS.WriteStream;
  readonly useColor?: boolean;
  readonly status: StatusState;
}

export interface HandleIdleInput {
  readonly token: KeyToken;
  readonly pageDistance: number;
  readonly scroll: (delta: number) => void;
  readonly interrupt: () => void;
}
