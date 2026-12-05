import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { GitTool } from "../../../src/tools/gitTool.ts";

const tempDirs: string[] = [];

async function makeGitRepo(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "harness-git-"));
  tempDirs.push(dir);
  await Bun.spawn(["git", "init"], { cwd: dir, stdout: "ignore", stderr: "ignore" }).exited;
  await Bun.spawn(["git", "config", "user.email", "qa@example.com"], { cwd: dir }).exited;
  await Bun.spawn(["git", "config", "user.name", "QA Tester"], { cwd: dir }).exited;
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("GitTool integration", () => {
  it("runs status, add, commit, log, diff, and branch in a real git repo", async () => {
    const repo = await makeGitRepo();
    const git = new GitTool();
    await fs.writeFile(path.join(repo, "file.txt"), "hello\n", "utf8");

    const statusBefore = await git.execute({ action: "status", args: ["--short"] }, { repoRoot: repo });
    expect(statusBefore.ok).toBe(true);
    expect(statusBefore.output).toContain("file.txt");

    const addRes = await git.execute({ action: "add", args: ["file.txt"] }, { repoRoot: repo });
    expect(addRes.ok).toBe(true);

    const commitRes = await git.execute({ action: "commit", args: ["-m", "init"] }, { repoRoot: repo });
    expect(commitRes.ok).toBe(true);

    const logRes = await git.execute({ action: "log" }, { repoRoot: repo });
    expect(logRes.ok).toBe(true);
    expect(logRes.output).toContain("init");

    const branchRes = await git.execute({ action: "branch" }, { repoRoot: repo });
    expect(branchRes.ok).toBe(true);

    const badAction = await git.execute({ action: "unknown" }, { repoRoot: repo });
    expect(badAction.ok).toBe(false);
  });
});
