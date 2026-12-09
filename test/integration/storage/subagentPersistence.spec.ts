import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Session } from "../../../src/core/types.ts";
import { openOrCreateSession } from "../../../src/runtime/sessionManager.ts";
import { orchestrateSubagents } from "../../../src/runtime/subagentOrchestrator.ts";
import { JsonSessionStore } from "../../../src/storage/jsonSessionStore.ts";
import { JsonlAuditLogger } from "../../../src/storage/jsonlAuditLogger.ts";
import {
  FakeApprovalPrompter,
  FakeClock,
  FakeIdGenerator,
  FakeLlmProvider,
  FakeToolRegistry,
  FakeUiRenderer,
} from "../../fakes/index.ts";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "harness-sub-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("TI-06 / TI-07: subagent persistence and audit logs", () => {
  it("persists agentDefinitions, subagents, activeAgentId across --continue and logs subagent_start/end", async () => {
    const home = await makeTempDir();
    const repo = await fs.mkdtemp(path.join(os.tmpdir(), "harness-subrepo-"));
    tempDirs.push(repo);

    const store = new JsonSessionStore(home);
    const auditLogger = new JsonlAuditLogger({ harnessHomeDir: home, repoRoot: repo });

    let session: Session = {
      id: "ses_sub_1",
      repoRoot: repo,
      model: "gemini-3.5-flash-lite",
      reasoningEffort: "auto",
      messages: [],
      plan: null,
      tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, lastPromptTokens: 0 },
      updatedAt: "2026-12-05T21:15:00Z",
      agentDefinitions: [
        { name: "reviewer", description: "Review code", systemPrompt: "Review carefully." },
      ],
    };

    const llm = new FakeLlmProvider([
      async () => [
        {
          type: "turn_complete",
          content: "Review complete.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 20, completionTokens: 10, totalTokens: 30 },
        },
      ],
    ]);

    const results = await orchestrateSubagents({
      tasks: [{ agentName: "reviewer", prompt: "Check src/" }],
      parentDepth: 0,
      deps: {
        llmProvider: llm,
        baseToolRegistry: new FakeToolRegistry([]),
        approvalPrompter: new FakeApprovalPrompter("approve"),
        sessionStore: store,
        auditLogger,
        uiRenderer: new FakeUiRenderer(),
        clock: new FakeClock(),
        idGenerator: new FakeIdGenerator(),
        contextWindowTokens: 10000,
      },
      getParentSession: () => session,
      updateParentSession: (update) => {
        session = update(session);
      },
    });

    session = { ...session, activeAgentId: results[0]?.subagentId ?? null };
    await store.save(session);

    const resumed = await openOrCreateSession(
      {
        repoRoot: repo,
        model: "gemini-3.5-flash-lite",
        reasoningEffort: "auto",
        continueLatest: true,
      },
      { sessionStore: store, clock: new FakeClock(), idGenerator: new FakeIdGenerator() },
    );

    expect(resumed.agentDefinitions?.[0]?.name).toBe("reviewer");
    expect(resumed.subagents?.length).toBe(1);
    expect(resumed.subagents?.[0]?.summary).toBe("Review complete.");
    expect(resumed.activeAgentId).toBe(results[0]?.subagentId);

    const logsRoot = path.join(home, "logs");
    const repoDirs = await fs.readdir(logsRoot);
    const logFiles = await fs.readdir(path.join(logsRoot, repoDirs[0]!));
    const logContent = await fs.readFile(path.join(logsRoot, repoDirs[0]!, logFiles[0]!), "utf8");
    expect(logContent).toContain("subagent_start");
    expect(logContent).toContain("subagent_end");
    expect(logContent).toContain(results[0]!.subagentId);
  });
});
