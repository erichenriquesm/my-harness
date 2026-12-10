import { describe, expect, it } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { filterSlashCommands, handleSlashCommand } from "../../../src/cli/slashCommands.ts";
import type { Session } from "../../../src/core/types.ts";
import { FakeSessionStore } from "../../fakes/index.ts";

function makeMemoryStdout(): { stream: NodeJS.WriteStream; getText: () => string } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(String(chunk));
      cb();
    },
  }) as unknown as NodeJS.WriteStream;
  return { stream, getText: () => chunks.join("") };
}

function makeSession(): Session {
  return {
    id: "ses_1",
    repoRoot: "/tmp/repo",
    model: "gemini-2.5-flash",
    reasoningEffort: "auto",
    messages: [{ id: "m1", role: "user", content: "hi", createdAt: "2026-12-05T20:00:00Z" }],
    plan: { items: [{ id: "1", title: "Step 1", status: "completed" }] },
    tokenUsage: { promptTokens: 100, completionTokens: 50, totalTokens: 150, lastPromptTokens: 100 },
    updatedAt: "2026-12-05T20:00:00Z",
  };
}

describe("slashCommands", () => {
  it("exports the current session by default and a selected session by ID", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "harness-export-command-"));
    const store = new FakeSessionStore();
    const active = { ...makeSession(), repoRoot: root };
    const previous = { ...active, id: "ses_old", messages: [{ id: "m2", role: "user" as const, content: "older", createdAt: "2026-12-05T20:00:00Z" }] };
    await store.save(previous);
    const out = makeMemoryStdout();
    const context = { session: active, contextWindowTokens: 1000, sessionStore: store, stdout: out.stream };

    const currentResult = await handleSlashCommand("/export current.md", context);
    const selectedResult = await handleSlashCommand("/export previous.md --session ses_old", context);
    expect(currentResult.session).toBe(active);
    expect(selectedResult.session).toBe(active);
    expect(await fs.readFile(path.join(root, "current.md"), "utf8")).toContain("Session ses_1");
    expect(await fs.readFile(path.join(root, "previous.md"), "utf8")).toContain("older");
    expect(out.getText()).toContain("may contain sensitive data");
    await fs.rm(root, { recursive: true, force: true });
  });

  it("requires an export path and rejects unknown session IDs", async () => {
    const out = makeMemoryStdout();
    const context = { session: makeSession(), contextWindowTokens: 1000, sessionStore: new FakeSessionStore(), stdout: out.stream };
    const missing = await handleSlashCommand("/export", context);
    const unknown = await handleSlashCommand("/export out.md --session ses_missing", context);
    expect(missing.session).toBe(context.session);
    expect(unknown.session).toBe(context.session);
    expect(out.getText()).toContain("Usage: /export");
    expect(out.getText()).toContain("was not found");
  });

  it("explains invalid export arguments and accepts the session_id alias", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "harness-export-alias-"));
    const active = { ...makeSession(), repoRoot: root };
    const previous = { ...active, id: "ses_old" };
    const store = new FakeSessionStore();
    await store.save(previous);
    const out = makeMemoryStdout();
    const context = { session: active, contextWindowTokens: 1000, sessionStore: store, stdout: out.stream };

    await handleSlashCommand("/export /tmp/export.md --bad-option x", context);
    expect(out.getText()).toContain('Unrecognized or incomplete option "--bad-option"');
    await handleSlashCommand("/export selected.md --session_id ses_old", context);
    expect(await fs.readFile(path.join(root, "selected.md"), "utf8")).toContain("Session ses_old");
    await fs.rm(root, { recursive: true, force: true });
  });

  it("handles /help, /status, /plan, /sessions, /model, /reasoning, /clear, /exit", async () => {
    const store = new FakeSessionStore();
    let session = makeSession();
    await store.save(session);

    const out = makeMemoryStdout();
    const ctx = () => ({ session, contextWindowTokens: 1000, sessionStore: store, stdout: out.stream });

    expect((await handleSlashCommand("normal text", ctx())).handled).toBe(false);
    expect((await handleSlashCommand("/help", ctx())).handled).toBe(true);
    expect(out.getText()).toContain("/reasoning");

    await handleSlashCommand("/status", ctx());
    expect(out.getText()).toContain("10.0%");

    await handleSlashCommand("/plan", ctx());
    expect(out.getText()).toContain("Step 1");

    await handleSlashCommand("/sessions", ctx());
    expect(out.getText()).toContain("ses_1");

    session = (await handleSlashCommand("/model gemini-3-flash-preview", ctx())).session;
    expect(session.model).toBe("gemini-3-flash-preview");

    session = (await handleSlashCommand("/reasoning high", ctx())).session;
    expect(session.reasoningEffort).toBe("high");

    session = (await handleSlashCommand("/clear", ctx())).session;
    expect(session.messages.length).toBe(0);

    const exitRes = await handleSlashCommand("/exit", ctx());
    expect(exitRes.exit).toBe(true);
  });

  it.each([
    ["gemini", "gemini-3.8-flash", "gpt-5.6-sol"],
    ["openai", "gpt-5.6-sol", "gemini-3.8-flash"],
    ["gpt", "gpt-5.6-sol", "gemini-3.8-flash"],
    ["anthropic", "claude-opus-4-6", "gemini-3.8-flash"],
    ["claude", "claude-opus-4-6", "gemini-3.8-flash"],
  ])("offers models for the active provider %s", async (provider, model, otherModel) => {
    const out = makeMemoryStdout();
    const result = await handleSlashCommand("/model", {
      session: makeSession(),
      provider,
      contextWindowTokens: 1000,
      sessionStore: new FakeSessionStore(),
      stdout: out.stream,
      ask: async () => "1",
    });

    expect(result.session.model).toBe(model);
    expect(out.getText()).toContain(`Select model for ${provider}`);
    expect(out.getText()).not.toContain(otherModel);
  });

  it("supports interactive select mode for /model and /reasoning", async () => {
    const store = new FakeSessionStore();
    let session = makeSession();
    const out = makeMemoryStdout();

    // Select model #2 from list
    session = (
      await handleSlashCommand("/model", {
        session,
        contextWindowTokens: 1000,
        sessionStore: store,
        stdout: out.stream,
        modelChoices: ["gemini-2.5-flash", "gemini-3.5-flash-lite"],
        ask: async () => "2",
      })
    ).session;
    expect(session.model).toBe("gemini-3.5-flash-lite");

    // Select custom model option (#3 -> enter custom ID)
    const answers = ["3", "gemini-custom-test"];
    session = (
      await handleSlashCommand("/model", {
        session,
        contextWindowTokens: 1000,
        sessionStore: store,
        stdout: out.stream,
        modelChoices: ["gemini-2.5-flash", "gemini-3.5-flash-lite"],
        ask: async () => answers.shift() ?? "",
      })
    ).session;
    expect(session.model).toBe("gemini-custom-test");

    // Select reasoning #4 ("high")
    session = (
      await handleSlashCommand("/reasoning", {
        session,
        contextWindowTokens: 1000,
        sessionStore: store,
        stdout: out.stream,
        ask: async () => "4",
      })
    ).session;
    expect(session.reasoningEffort).toBe("high");
  });

  it("persists a changed model through the configured callback", async () => {
    const out = makeMemoryStdout();
    const savedModels: string[] = [];
    await handleSlashCommand("/model gpt-5.6-sol", {
      session: makeSession(),
      contextWindowTokens: 1000,
      sessionStore: new FakeSessionStore(),
      stdout: out.stream,
      saveModel: async (model) => { savedModels.push(model); },
    });

    expect(savedModels).toEqual(["gpt-5.6-sol"]);
  });

  it("filters slash commands live when typing /", async () => {
    expect(filterSlashCommands("/").length).toBeGreaterThanOrEqual(8);
    expect(filterSlashCommands("/m").map((c) => c.name)).toEqual(["/model", "/mode"]);
    expect(filterSlashCommands("/re").map((c) => c.name)).toEqual(["/reasoning", "/resume"]);
    expect(filterSlashCommands("hello")).toEqual([]);

    const out = makeMemoryStdout();
    const res = await handleSlashCommand("/", {
      session: makeSession(),
      contextWindowTokens: 1000,
      sessionStore: new FakeSessionStore(),
      stdout: out.stream,
    });
    expect(res.handled).toBe(true);
    expect(out.getText()).toContain("/model");
    expect(out.getText()).toContain("/resume");
  });

  it("supports /resume directly and via interactive select mode", async () => {
    const store = new FakeSessionStore();
    const s1 = makeSession();
    const s2 = {
      ...makeSession(),
      id: "ses_2",
      model: "gpt-4.1",
      messages: [
        { id: "m1", role: "user" as const, content: "old", createdAt: "2026-12-05T20:10:00Z" },
        { id: "m2", role: "assistant" as const, content: "reply", createdAt: "2026-12-05T20:10:01Z" },
      ],
      updatedAt: "2026-12-05T20:10:01Z",
    };
    await store.save(s1);
    await store.save(s2);

    const out = makeMemoryStdout();
    const direct = await handleSlashCommand("/resume ses_2", {
      session: s1,
      contextWindowTokens: 1000,
      sessionStore: store,
      stdout: out.stream,
    });
    expect(direct.session.id).toBe("ses_2");

    const selected = await handleSlashCommand("/resume", {
      session: s2,
      contextWindowTokens: 1000,
      sessionStore: store,
      stdout: out.stream,
      ask: async () => "2",
    });
    expect(selected.session.id).toBe("ses_1");
  });

  it("TU-17: /agents, /agent, and /back switch focus between coordinator and subagents", async () => {
    const store = new FakeSessionStore();
    const sessionWithSubs = {
      ...makeSession(),
      subagents: [
        {
          id: "sub_1",
          agentName: "explorer",
          role: "Explore cli",
          depth: 1,
          status: "completed" as const,
          model: "gemini-3.5-flash-lite",
          reasoningEffort: "low" as const,
          systemPrompt: "Explore.",
          messages: [],
          tokenUsage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, lastPromptTokens: 10 },
          summary: "Explored CLI files.",
          updatedAt: "2026-12-05T21:15:00Z",
        },
      ],
    };

    const out = makeMemoryStdout();

    const viaSelect = await handleSlashCommand("/agents", {
      session: sessionWithSubs,
      contextWindowTokens: 1000,
      sessionStore: store,
      stdout: out.stream,
      ask: async () => "2",
    });
    expect(viaSelect.session.activeAgentId).toBe("sub_1");

    const back = await handleSlashCommand("/back", {
      session: viaSelect.session,
      contextWindowTokens: 1000,
      sessionStore: store,
      stdout: out.stream,
    });
    expect(back.session.activeAgentId).toBeNull();

    const directByName = await handleSlashCommand("/agent explorer", {
      session: back.session,
      contextWindowTokens: 1000,
      sessionStore: store,
      stdout: out.stream,
    });
    expect(directByName.session.activeAgentId).toBe("sub_1");

    const toMain = await handleSlashCommand("/agent main", {
      session: directByName.session,
      contextWindowTokens: 1000,
      sessionStore: store,
      stdout: out.stream,
    });
    expect(toMain.session.activeAgentId).toBeNull();
  });

  it("supports /mode directly and via interactive select mode", async () => {
    const store = new FakeSessionStore();
    const s = makeSession();
    const out = makeMemoryStdout();

    const selected = await handleSlashCommand("/mode", {
      session: s,
      contextWindowTokens: 1000,
      sessionStore: store,
      stdout: out.stream,
      ask: async () => "2",
    });
    expect(selected.session.permissionMode).toBe("auto-edit");

    const direct = await handleSlashCommand("/mode autonomous", {
      session: selected.session,
      contextWindowTokens: 1000,
      sessionStore: store,
      stdout: out.stream,
    });
    expect(direct.session.permissionMode).toBe("autonomous");
  });

  it("does not treat absolute file paths starting with / as slash commands", async () => {
    const store = new FakeSessionStore();
    const s = makeSession();
    const out = makeMemoryStdout();

    const pathPrompt = await handleSlashCommand(
      "/Users/ericmotta/Pictures/WhatsApp\\ Image\\ 2026-08-29.jpeg veja esta imagem",
      {
        session: s,
        contextWindowTokens: 1000,
        sessionStore: store,
        stdout: out.stream,
      },
    );
    expect(pathPrompt.handled).toBe(false);
    expect(out.getText()).toBe("");

    const rootFilePrompt = await handleSlashCommand("/README.md explique este arquivo", {
      session: s,
      contextWindowTokens: 1000,
      sessionStore: store,
      stdout: out.stream,
    });
    expect(rootFilePrompt.handled).toBe(false);
    expect(out.getText()).toBe("");
  });
});
