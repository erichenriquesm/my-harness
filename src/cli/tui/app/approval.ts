import type { ApprovalRequest } from "../../../core/types.ts";
import type { KeyToken } from "../../replInput.ts";
import type { ApprovalModal } from "../model.ts";
import type { ApprovalDecision } from "./types/index.ts";

export function createApprovalModal(request: ApprovalRequest): ApprovalModal {
  const source = request.agentLabel ? `${request.agentLabel} → ${request.toolName}` : request.toolName;
  return {
    title: `Approval required · ${source}`,
    lines: [`Reason: ${request.reason}`, `Command: ${request.commandPreview}`],
    hint: "[y] allow once · [a] always this session · [n] deny",
  };
}

export function parseApprovalDecision(token: KeyToken): ApprovalDecision | null {
  if (token.type === "text") {
    const key = token.text.trim().toLowerCase();
    if (["a", "always", "sempre"].includes(key)) return "approve_session";
    if (["y", "yes", "s", "sim"].includes(key)) return "approve";
    if (["n", "no", "nao", "não"].includes(key)) return "deny";
  }
  if (["submit", "sigint", "eof"].includes(token.type)) return "deny";
  return null;
}

export class ApprovalDialog {
  private currentModal: ApprovalModal | null = null;
  private resolveDecision: ((decision: ApprovalDecision) => void) | null = null;

  get modal(): ApprovalModal | null {
    return this.currentModal;
  }

  get isOpen(): boolean {
    return this.resolveDecision !== null;
  }

  request(request: ApprovalRequest, render: () => void): Promise<ApprovalDecision> {
    this.currentModal = createApprovalModal(request);
    return new Promise((resolve) => {
      this.resolveDecision = resolve;
      render();
    });
  }

  handleKey(token: KeyToken, abort: () => void, render: () => void): void {
    if (token.type === "sigint") abort();
    const decision = parseApprovalDecision(token);
    if (!decision) return;
    const resolve = this.resolveDecision;
    this.resolveDecision = null;
    this.currentModal = null;
    render();
    resolve?.(decision);
  }

  cancel(): void {
    const resolve = this.resolveDecision;
    this.resolveDecision = null;
    this.currentModal = null;
    resolve?.("deny");
  }
}
