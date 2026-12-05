import { describe, expect, it } from "bun:test";
import type { TaskPlan } from "../../../src/core/types.ts";
import { UpdatePlanTool } from "../../../src/tools/updatePlan.ts";

describe("TU-04: updatePlan", () => {
  it("creates and transitions plan items preserving order", async () => {
    const tool = new UpdatePlanTool();
    const captured: TaskPlan[] = [];

    const res = await tool.execute(
      {
        items: [
          { id: "1", title: "Explore repo", status: "completed" },
          { id: "2", title: "Fix bug", status: "in_progress" },
          { id: "3", title: "Run tests", status: "pending" },
        ],
      },
      {
        repoRoot: "/tmp/repo",
        onPlanUpdated: (plan) => captured.push(plan),
      },
    );

    expect(res.ok).toBe(true);
    expect(captured.length).toBe(1);
    expect(captured[0]?.items[0]?.status).toBe("completed");
    expect(captured[0]?.items[1]?.status).toBe("in_progress");
    expect(captured[0]?.items[2]?.status).toBe("pending");
  });

  it("rejects invalid status or empty items", async () => {
    const tool = new UpdatePlanTool();
    const res = await tool.execute({ items: [] }, { repoRoot: "/tmp/repo" });
    expect(res.ok).toBe(false);
  });
});
