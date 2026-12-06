import { describe, expect, it } from "bun:test";
import type { ApprovalRequest } from "../../../src/core/types.ts";
import type { ApprovalPrompter } from "../../../src/runtime/contracts.ts";
import { SerializedApprovalPrompter } from "../../../src/runtime/serializedApprovalPrompter.ts";

describe("TU-13: SerializedApprovalPrompter", () => {
  it("serializes concurrent approval requests in FIFO order and invokes onBeforePrompt", async () => {
    const timeline: string[] = [];
    let activeCount = 0;
    let maxActive = 0;

    const inner: ApprovalPrompter = {
      async requestApproval(req: ApprovalRequest) {
        activeCount += 1;
        maxActive = Math.max(maxActive, activeCount);
        timeline.push(`start:${req.agentLabel ?? "main"}`);
        await Promise.resolve();
        timeline.push(`end:${req.agentLabel ?? "main"}`);
        activeCount -= 1;
        return req.agentLabel?.includes("sub_1") ? "approve" : "deny";
      },
    };

    let clearedCount = 0;
    const serialized = new SerializedApprovalPrompter(inner, () => {
      clearedCount += 1;
    });

    const [r1, r2] = await Promise.all([
      serialized.requestApproval({
        toolName: "runCommand",
        reason: "push",
        commandPreview: "git push",
        agentLabel: "agent:a (sub_1)",
      }),
      serialized.requestApproval({
        toolName: "runCommand",
        reason: "rm",
        commandPreview: "rm -rf dist",
        agentLabel: "agent:b (sub_2)",
      }),
    ]);

    expect(maxActive).toBe(1);
    expect(clearedCount).toBe(2);
    expect(r1).toBe("approve");
    expect(r2).toBe("deny");
    expect(timeline).toEqual([
      "start:agent:a (sub_1)",
      "end:agent:a (sub_1)",
      "start:agent:b (sub_2)",
      "end:agent:b (sub_2)",
    ]);
  });
});
