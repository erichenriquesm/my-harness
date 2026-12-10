import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { handleSlashCommand } from "../../../src/cli/slashCommands.ts";
import type { Session } from "../../../src/core/types.ts";
import { SessionExportError } from "../../../src/cli/sessionExport/types/export.ts";
import { writeSessionMarkdown } from "../../../src/cli/sessionExport/writeSessionMarkdown.ts";
import { FakeSessionStore } from "../../fakes/index.ts";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

describe("writeSessionMarkdown", () => {
  it("TI-01: exports the active session to a relative path", async () => {
    const root = await makeTemporaryDirectory();
    const session = makeSession(root, "ses_active", "current conversation");
    const store = new FakeSessionStore();
    const stdout = makeMemoryStdout();

    await handleSlashCommand("/export current.md", { session, contextWindowTokens: 1000, sessionStore: store, stdout });

    expect(await fs.readFile(path.join(root, "current.md"), "utf8")).toContain("current conversation");
  });

  it("TI-01: exports to an explicit absolute path and reports the destination", async () => {
    const root = await makeTemporaryDirectory();
    const destination = path.join(root, "absolute.md");
    const stdout = makeCapturedStdout();
    await handleSlashCommand(`/export ${destination}`, {
      session: makeSession(root, "ses_active", "absolute content"),
      contextWindowTokens: 1000,
      sessionStore: new FakeSessionStore(),
      stdout: stdout.stream,
    });
    expect(await fs.readFile(destination, "utf8")).toContain("absolute content");
    expect(stdout.output()).toContain(destination);
    expect(stdout.output()).toContain("may contain sensitive data");
  });

  it("TI-04: exports a saved session ID without changing active session", async () => {
    const root = await makeTemporaryDirectory();
    const active = makeSession(root, "ses_active", "active content");
    const saved = makeSession(root, "ses_saved", "saved content");
    const store = new FakeSessionStore();
    await store.save(saved);
    const stdout = makeMemoryStdout();

    const result = await handleSlashCommand("/export saved.md --session ses_saved", {
      session: active, contextWindowTokens: 1000, sessionStore: store, stdout,
    });

    expect(result.session).toBe(active);
    expect(await fs.readFile(path.join(root, "saved.md"), "utf8")).toContain("saved content");
    expect(await fs.readFile(path.join(root, "saved.md"), "utf8")).not.toContain("active content");
  });

  it("TI-04: refuses a saved session whose repository does not match", async () => {
    const root = await makeTemporaryDirectory();
    const otherRoot = await makeTemporaryDirectory();
    const store = new FakeSessionStore();
    store.sessions.set(`${root}::ses_foreign`, makeSession(otherRoot, "ses_foreign", "foreign content"));
    const stdout = makeCapturedStdout();
    const active = makeSession(root, "ses_active", "active content");

    const result = await handleSlashCommand("/export foreign.md --session ses_foreign", {
      session: active, contextWindowTokens: 1000, sessionStore: store, stdout: stdout.stream,
    });
    expect(result.session).toBe(active);
    expect(stdout.output()).toContain("belongs to another repository");
    expect(await fs.readdir(root)).toEqual([]);
  });

  it("refuses to modify an existing destination", async () => {
    const root = await makeTemporaryDirectory();
    const destination = path.join(root, "existing.md");
    await fs.writeFile(destination, "keep this", "utf8");

    await expect(writeSessionMarkdown({ repoRoot: root, path: "existing.md", markdown: "replace" }))
      .rejects.toMatchObject({ code: "DESTINATION_EXISTS" });
    expect(await fs.readFile(destination, "utf8")).toBe("keep this");
  });

  it("refuses to follow an existing symlink destination", async () => {
    const root = await makeTemporaryDirectory();
    const target = path.join(root, "target.md");
    const link = path.join(root, "link.md");
    await fs.writeFile(target, "keep this", "utf8");
    await fs.symlink(target, link);

    await expect(writeSessionMarkdown({ repoRoot: root, path: "link.md", markdown: "replace" }))
      .rejects.toMatchObject({ code: "DESTINATION_EXISTS" });
    expect(await fs.readFile(target, "utf8")).toBe("keep this");
  });

  it("rejects invalid extensions and missing parent directories without creating files", async () => {
    const root = await makeTemporaryDirectory();

    await expect(writeSessionMarkdown({ repoRoot: root, path: "notes.txt", markdown: "content" }))
      .rejects.toBeInstanceOf(SessionExportError);
    await expect(writeSessionMarkdown({ repoRoot: root, path: "missing/notes.md", markdown: "content" }))
      .rejects.toMatchObject({ code: "DESTINATION_UNAVAILABLE", message: expect.stringContaining("directory does not exist") });
    expect(await fs.readdir(root)).toEqual([]);
  });

  it("writes UTF-8 to a relative path with owner-only permissions", async () => {
    const root = await makeTemporaryDirectory();
    const output = await writeSessionMarkdown({ repoRoot: root, path: "export.md", markdown: "olá\n" });

    expect(output.absolutePath).toBe(path.join(root, "export.md"));
    expect(await fs.readFile(output.absolutePath, "utf8")).toBe("olá\n");
    expect((await fs.stat(output.absolutePath)).mode & 0o777).toBe(0o600);
  });
});

function makeSession(repoRoot: string, id: string, content: string): Session {
  return {
    id, repoRoot, model: "test-model", reasoningEffort: "off",
    messages: [{ id: `${id}_message`, role: "user", content, createdAt: "2026-12-10T12:00:00Z" }],
    plan: null,
    tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, lastPromptTokens: 0 },
    updatedAt: "2026-12-10T12:00:00Z",
  };
}

function makeMemoryStdout(): NodeJS.WriteStream {
  return new Writable({ write(_chunk, _encoding, callback) { callback(); } }) as unknown as NodeJS.WriteStream;
}

function makeCapturedStdout(): { stream: NodeJS.WriteStream; output: () => string } {
  const chunks: string[] = [];
  const stream = new Writable({ write(chunk, _encoding, callback) { chunks.push(String(chunk)); callback(); } }) as unknown as NodeJS.WriteStream;
  return { stream, output: () => chunks.join("") };
}

async function makeTemporaryDirectory(): Promise<string> {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "harness-session-export-"));
  temporaryDirectories.push(directory);
  return directory;
}
