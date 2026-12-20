import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ApplyPatchTool } from "../../../src/tools/applyPatch.ts";
import { EditFileTool } from "../../../src/tools/editFile.ts";
import { FindFilesTool } from "../../../src/tools/findFiles.ts";
import { ListDirectoryTool } from "../../../src/tools/listDirectory.ts";
import { ReadFileTool } from "../../../src/tools/readFile.ts";
import { RunCommandTool } from "../../../src/tools/runCommand.ts";
import { SearchTextTool } from "../../../src/tools/searchText.ts";
import { WriteFileTool } from "../../../src/tools/writeFile.ts";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "harness-tools-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("TI-01 / TI-02: local workspace tools", () => {
  it("TI-01: reads line ranges, searches ignoring .gitignore, edits, and applies patches with diff", async () => {
    const repo = await makeTempDir();
    await fs.writeFile(path.join(repo, ".gitignore"), "ignored.txt\n", "utf8");
    await fs.writeFile(path.join(repo, "ignored.txt"), "needle\n", "utf8");

    const writeTool = new WriteFileTool();
    const writeRes = await writeTool.execute(
      { path: "src/app.ts", content: "line1\nconst x = 1;\nline3\nline4\n" },
      { repoRoot: repo },
    );
    expect(writeRes.ok).toBe(true);
    expect(writeRes.diff).toContain("+const x = 1;");

    const readTool = new ReadFileTool();
    const readRes = await readTool.execute({ path: "src/app.ts", startLine: 2, endLine: 3 }, { repoRoot: repo });
    expect(readRes.ok).toBe(true);
    expect(readRes.output).toContain("2: const x = 1;");
    expect(readRes.output).not.toContain("1: line1");

    const listTool = new ListDirectoryTool();
    const listRes = await listTool.execute({ path: "." }, { repoRoot: repo });
    expect(listRes.output).toContain("src/");
    expect(listRes.output).not.toContain("ignored.txt");

    const searchTool = new SearchTextTool();
    const searchRes = await searchTool.execute({ query: "const x" }, { repoRoot: repo });
    expect(searchRes.output).toContain("src/app.ts:2:");

    const findTool = new FindFilesTool();
    const findRes = await findTool.execute({ pattern: "**/*.ts" }, { repoRoot: repo });
    expect(findRes.output).toContain("src/app.ts");

    const editTool = new EditFileTool();
    const editRes = await editTool.execute(
      { path: "src/app.ts", target: "const x = 1;", replacement: "const x = 2;" },
      { repoRoot: repo },
    );
    expect(editRes.ok).toBe(true);
    expect(editRes.diff).toContain("-const x = 1;");
    expect(editRes.diff).toContain("+const x = 2;");

    const patchTool = new ApplyPatchTool();
    const badPatch = await patchTool.execute(
      { path: "src/app.ts", patch: "@@ -2,1 +2,1 @@\n-const x = 999;\n+const x = 3;" },
      { repoRoot: repo },
    );
    expect(badPatch.ok).toBe(false);

    const goodPatch = await patchTool.execute(
      { path: "src/app.ts", patch: "@@ -2,1 +2,1 @@\n-const x = 2;\n+const x = 42;" },
      { repoRoot: repo },
    );
    expect(goodPatch.ok).toBe(true);
    expect(await fs.readFile(path.join(repo, "src/app.ts"), "utf8")).toContain("const x = 42;");
  });

  it("uses the normal creation mode even when overwriting is enabled", async () => {
    const repoRoot = await makeTempDir();
    const writer = new WriteFileTool();
    const reference = path.join(repoRoot, "reference.txt");
    const target = path.join(repoRoot, "new.txt");
    await fs.writeFile(reference, "reference");

    const result = await writer.execute({ path: "new.txt", content: "first", overwrite: true }, { repoRoot });

    expect(result.output).toBe("Created new.txt");
    expect((await fs.stat(target)).mode & 0o777).toBe((await fs.stat(reference)).mode & 0o777);
    expect(await fs.readFile(target, "utf8")).toBe("first");
  });

  it("keeps an existing file unless overwrite is set and returns the replacement diff", async () => {
    const repoRoot = await makeTempDir();
    const writer = new WriteFileTool();
    const target = path.join(repoRoot, "existing.txt");
    await fs.writeFile(target, "original");

    const rejected = await writer.execute({ path: "existing.txt", content: "changed" }, { repoRoot });
    expect(rejected.ok).toBe(false);
    expect(await fs.readFile(target, "utf8")).toBe("original");

    const changed = await writer.execute({ path: "existing.txt", content: "changed", overwrite: true }, { repoRoot });
    expect(changed.output).toBe("Overwrote existing.txt");
    expect(changed.diff).toContain("-original\n+changed");
    expect(await fs.readFile(target, "utf8")).toBe("changed");
  });

  it("limits excerpts by UTF-8 bytes and can resume after a long line", async () => {
    const repoRoot = await makeTempDir();
    const reader = new ReadFileTool();
    await fs.writeFile(path.join(repoRoot, "multiline.txt"), `first\n${"é".repeat(20_000)}\nlast\n`);

    const excerpt = await reader.execute({ path: "multiline.txt" }, { repoRoot });
    expect(excerpt.output).toStartWith("1: first\n... [truncated.");

    const lastLine = await reader.execute({ path: "multiline.txt", startLine: 3, endLine: 3 }, { repoRoot });
    expect(lastLine.output).toBe("3: last");
  });

  it("TI-02: runCommand captures output, enforces timeout, aborts via AbortSignal, and truncates > 16KB", async () => {
    const repo = await makeTempDir();
    const cmdTool = new RunCommandTool(5000);

    const okRes = await cmdTool.execute({ command: "echo hello && echo err >&2" }, { repoRoot: repo });
    expect(okRes.ok).toBe(true);
    expect(okRes.output).toContain("hello");
    expect(okRes.output).toContain("err");

    const bigRes = await cmdTool.execute(
      { command: "bun -e \"console.log('a'.repeat(25000))\"" },
      { repoRoot: repo },
    );
    expect(bigRes.ok).toBe(true);
    expect(bigRes.output).toContain("truncated at 16 KB");

    const timeoutRes = await cmdTool.execute(
      { command: "sleep 2", timeoutMs: 80 },
      { repoRoot: repo },
    );
    expect(timeoutRes.ok).toBe(false);
    expect(timeoutRes.output).toContain("timed out");

    const controller = new AbortController();
    setTimeout(() => controller.abort(), 60);
    const abortRes = await cmdTool.execute(
      { command: "sleep 2" },
      { repoRoot: repo, signal: controller.signal },
    );
    expect(abortRes.ok).toBe(false);
    expect(abortRes.output).toContain("aborted");
  });
});
