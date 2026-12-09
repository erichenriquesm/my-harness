import type { StatusState } from "../model.ts";

export type ApprovalDecision = "approve" | "approve_session" | "deny";

export interface TuiAppOptions {
  readonly stdin?: NodeJS.ReadStream;
  readonly stdout?: NodeJS.WriteStream;
  readonly useColor?: boolean;
  readonly status: StatusState;
}
