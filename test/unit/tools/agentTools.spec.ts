import { describe, expect, it } from "bun:test";
import type { Session } from "../../../src/core/types.ts";
import { DefineAgentTool } from "../../../src/tools/agentTools.ts";
import { FakeAuditLogger, FakeClock, FakeToolExecutor, FakeToolRegistry } from "../../fakes/index.ts";

describe("TU-14: DefineAgentTool", () => {
  it("validates allowedTools, prevents unknown tools or 'main', and saves definition to session", async () => {
    const baseRegistry = new FakeToolRegistry([
      new FakeToolExecutor("readFile", async () => ({ toolCallId: "", toolName: "readFile", ok: true, output: "" })),
      new FakeToolExecutor("searchText", async () => ({ toolCallId: "", toolName: "searchText", ok: true, output: "" })),
    ]);
    const auditLogger = new FakeAuditLogger();
    const tool = new DefineAgentTool({ baseRegistry, auditLogger, clock: new FakeClock() });

    let session: Session = {
      id: "ses_1",
      repoRoot: "/tmp/repo",
      model: "gemini-3.5-flash-lite",
      reasoningEffort: "auto",
      messages: [],
      plan: null,
      tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, lastPromptTokens: 0 },
      updatedAt: "2026-12-05T21:00:00Z",
    };

    const ctx = {
      repoRoot: "/tmp/repo",
      getSession: () => session,
      updateSession: (updater: (s: Session) => Session) => {
        session = updater(session);
      },
    };

    const badMain = await tool.execute(
      { name: "main", description: "bad", systemPrompt: "sys" },
      ctx,
    );
    expect(badMain.ok).toBe(false);

    const badTool = await tool.execute(
      { name: "explorer", description: "explore", systemPrompt: "sys", allowedTools: ["nonExistent"] },
      ctx,
    );
    expect(badTool.ok).toBe(false);

    const okRes = await tool.execute(
      {
        name: "explorer",
        description: "Read-only explorer",
        systemPrompt: "Explore files.",
        allowedTools: ["readFile", "searchText"],
        reasoningEffort: "low",
      },
      ctx,
    );
    expect(okRes.ok).toBe(true);
    expect(session.agentDefinitions?.length).toBe(1);
    expect(session.agentDefinitions?.[0]?.name).toBe("explorer");
    expect(auditLogger.entries.some((e) => e.eventType === "subagent_define" && e.agentName === "explorer")).toBe(true);
  });
});
