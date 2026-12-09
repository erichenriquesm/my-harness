import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadConfig, saveUserConfig } from "../../../src/config/loadConfig.ts";
import { runCli } from "../../../src/main.ts";
import { MissingConfigError } from "../../../src/core/errors.ts";
import type { Session } from "../../../src/core/types.ts";
import { openOrCreateSession } from "../../../src/runtime/sessionManager.ts";
import { JsonSessionStore } from "../../../src/storage/jsonSessionStore.ts";
import { JsonlAuditLogger } from "../../../src/storage/jsonlAuditLogger.ts";
import { resolveRepoRoot } from "../../../src/storage/repoResolver.ts";
import { FakeClock, FakeIdGenerator } from "../../fakes/index.ts";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "harness-storage-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe("TI-03 / TI-04: loadConfig, JsonSessionStore, and JsonlAuditLogger", () => {
  it("uses the saved OpenAI model when the environment supplies a Gemini model", async () => {
    const home = await makeTempDir();
    await saveUserConfig({ provider: "openai", model: "gpt-4o", apiKey: "openai-test-key" }, home);
    const config = await loadConfig({
      env: { HARNESS_MODEL: "gemini-3.5-flash-lite" },
      harnessHomeDir: home,
    });
    expect(config).toMatchObject({ provider: "openai", model: "gpt-4o" });
  });

  it("rejects an explicit model from another provider before sending a request", async () => {
    const home = await makeTempDir();
    await expect(loadConfig({
      env: { OPENAI_API_KEY: "openai-test-key" },
      harnessHomeDir: home,
      providerOverride: "gpt",
      modelOverride: "gemini-3.5-flash-lite",
    })).rejects.toThrow('Model "gemini-3.5-flash-lite" does not match provider "gpt"');
  });

  it("lets custom endpoints accept model IDs supported by their gateway", async () => {
    const home = await makeTempDir();
    const config = await loadConfig({
      env: { OPENAI_API_KEY: "gateway-test-key", OPENAI_BASE_URL: "http://localhost:8080" },
      harnessHomeDir: home,
      providerOverride: "gpt",
      modelOverride: "gemini-3.5-flash-lite",
    });
    expect(config.model).toBe("gemini-3.5-flash-lite");
  });

  it("never sends a saved key to a different provider and recognizes aliases of the saved provider", async () => {
    const home = await makeTempDir();
    await saveUserConfig({ provider: "gpt", model: "gpt-4o", apiKey: "openai-test-key" }, home);
    const config = await loadConfig({ env: {}, harnessHomeDir: home, providerOverride: "openai" });
    expect(config.apiKey).toBe("openai-test-key");
    await expect(loadConfig({
      env: {},
      harnessHomeDir: home,
      providerOverride: "gemini",
      modelOverride: "gemini-3.5-flash-lite",
    })).rejects.toMatchObject({ code: "MISSING_API_KEY" });
  });

  it("loads GEMINI_API_KEY exclusively from env and resolves model from config", async () => {
    const home = await makeTempDir();
    await expect(loadConfig({ env: {}, harnessHomeDir: home })).rejects.toThrow(MissingConfigError);

    await fs.writeFile(path.join(home, "config.json"), JSON.stringify({ model: "gemini-2.5-flash" }), "utf8");
    const cfg = await loadConfig({
      env: { GEMINI_API_KEY: "AIzaFakeSecretKeyValue1234567890" },
      harnessHomeDir: home,
    });

    expect(cfg.apiKey).toBe("AIzaFakeSecretKeyValue1234567890");
    expect(cfg.model).toBe("gemini-2.5-flash");
    expect(cfg.reasoningEffort).toBe("auto");

    // Global config fallback & `harness config` CLI
    const home2 = await makeTempDir();
    const exitCode = await runCli(
      ["config", "--provider", "gemini", "--model", "gemini-2.5-flash", "--api-key", "AIzaSavedInConfig"],
      { env: { HARNESS_HOME: home2 } },
    );
    expect(exitCode).toBe(0);
    const cfgFromFile = await loadConfig({ env: {}, harnessHomeDir: home2 });
    expect(cfgFromFile.provider).toBe("gemini");
    expect(cfgFromFile.model).toBe("gemini-2.5-flash");
    expect(cfgFromFile.apiKey).toBe("AIzaSavedInConfig");

    await saveUserConfig({ model: "gemini-3.5-flash-lite" }, home2);
    const updatedCfg = await loadConfig({ env: {}, harnessHomeDir: home2 });
    expect(updatedCfg.model).toBe("gemini-3.5-flash-lite");
    expect(updatedCfg.apiKey).toBe("AIzaSavedInConfig");
  });

  it("TI-03: saves atomically, isolates by repoRoot, resolves same git root from subdirs, and resumes --continue", async () => {
    const home = await makeTempDir();
    const repoA = await makeTempDir();
    const repoB = await makeTempDir();

    const initProc = Bun.spawn(["git", "init"], { cwd: repoA, stdout: "ignore", stderr: "ignore" });
    await initProc.exited;
    const subDirA = path.join(repoA, "packages", "sub");
    await fs.mkdir(subDirA, { recursive: true });

    const resolvedFromRoot = await resolveRepoRoot(repoA);
    const resolvedFromSub = await resolveRepoRoot(subDirA);
    expect(resolvedFromSub).toBe(resolvedFromRoot);

    const store = new JsonSessionStore(home);
    const sessionA: Session = {
      id: "ses_a1",
      repoRoot: resolvedFromRoot,
      model: "gemini-2.5-flash",
      reasoningEffort: "auto",
      messages: [{ id: "m1", role: "user", content: "hello repo A", createdAt: "2026-12-05T20:00:00Z" }],
      plan: null,
      tokenUsage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, lastPromptTokens: 10 },
      updatedAt: "2026-12-05T20:00:01.000Z",
    };
    const sessionB: Session = {
      ...sessionA,
      id: "ses_b1",
      repoRoot: await fs.realpath(repoB),
    };

    await store.save(sessionA);
    await store.save(sessionB);

    const resumedA = await openOrCreateSession(
      {
        repoRoot: resolvedFromSub,
        model: "gemini-2.5-flash",
        reasoningEffort: "auto",
        continueLatest: true,
      },
      { sessionStore: store, clock: new FakeClock(), idGenerator: new FakeIdGenerator() },
    );

    expect(resumedA.id).toBe("ses_a1");
    expect(resumedA.messages[0]?.content).toBe("hello repo A");

    const resumedById = await openOrCreateSession(
      {
        repoRoot: resolvedFromRoot,
        model: "gemini-2.5-flash",
        reasoningEffort: "auto",
        resumeSessionId: "ses_a1",
      },
      { sessionStore: store, clock: new FakeClock(), idGenerator: new FakeIdGenerator() },
    );
    expect(resumedById.id).toBe("ses_a1");

    await expect(
      openOrCreateSession(
        {
          repoRoot: resolvedFromRoot,
          model: "gemini-2.5-flash",
          reasoningEffort: "auto",
          resumeSessionId: "missing_id",
        },
        { sessionStore: store, clock: new FakeClock(), idGenerator: new FakeIdGenerator() },
      ),
    ).rejects.toThrow("SESSION_NOT_FOUND".length ? /not found/i : /./);
  });

  it("TI-04: writes valid JSONL audit logs and redacts GEMINI_API_KEY", async () => {
    const home = await makeTempDir();
    const repoRoot = "/tmp/fake-repo";
    const secret = "AIzaTestSuperSecretKey987654321";
    const logger = new JsonlAuditLogger({ harnessHomeDir: home, repoRoot, secretsToRedact: [secret] });

    await logger.log({
      timestamp: "2026-12-05T20:10:00.000Z",
      sessionId: "ses_1",
      eventType: "tool_call",
      toolName: "runCommand",
      summary: `curl -H "Authorization: Bearer tok123" https://x?key=${secret}`,
      decision: "auto_allowed",
      ok: true,
      durationMs: 12,
    });

    const logsDir = path.join(home, "logs");
    const repoDirs = await fs.readdir(logsDir);
    expect(repoDirs.length).toBe(1);
    const logFile = path.join(logsDir, repoDirs[0]!, "2026-12-05.jsonl");
    const content = await fs.readFile(logFile, "utf8");

    expect(content).not.toContain(secret);
    expect(content).not.toContain("tok123");
    expect(content).toContain("[REDACTED]");
    const parsed = JSON.parse(content.trim()) as { sessionId: string; ok: boolean };
    expect(parsed.sessionId).toBe("ses_1");
    expect(parsed.ok).toBe(true);
  });
});
