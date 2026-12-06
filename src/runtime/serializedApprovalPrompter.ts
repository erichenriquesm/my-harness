import type { ApprovalRequest } from "../core/types.ts";
import type { ApprovalPrompter } from "../runtime/contracts.ts";

export class SerializedApprovalPrompter implements ApprovalPrompter {
  private readonly inner: ApprovalPrompter;
  private readonly onBeforePrompt?: () => void;
  private queue: Promise<void> = Promise.resolve();

  constructor(inner: ApprovalPrompter, onBeforePrompt?: () => void) {
    this.inner = inner;
    this.onBeforePrompt = onBeforePrompt;
  }

  requestApproval(request: ApprovalRequest): Promise<"approve" | "approve_session" | "deny"> {
    const task = this.queue.then(async () => {
      this.onBeforePrompt?.();
      return await this.inner.requestApproval(request);
    });

    this.queue = task.then(
      () => undefined,
      () => undefined,
    );

    return task;
  }
}
