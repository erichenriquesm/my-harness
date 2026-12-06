import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadProjectInstructions } from "../../../src/storage/projectInstructionsLoader.ts";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "harness-proj-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("loadProjectInstructions", () => {
  it("loads AGENTS.md, .agents/rules/*.md, and .agents/skills/*/SKILL.md frontmatter", async () => {
    const repo = await makeTempDir();
    await fs.writeFile(path.join(repo, "AGENTS.md"), "# Agent Guide\nFollow KISS.", "utf8");
    await fs.mkdir(path.join(repo, ".agents", "rules"), { recursive: true });
    await fs.writeFile(path.join(repo, ".agents", "rules", "code.md"), "No any.", "utf8");
    await fs.mkdir(path.join(repo, ".agents", "skills", "qa-check"), { recursive: true });
    await fs.writeFile(
      path.join(repo, ".agents", "skills", "qa-check", "SKILL.md"),
      [
        "---",
        "name: qa-check",
        "description: >-",
        "  Run full QA checks",
        "  on the project.",
        "---",
        "",
        "# Full instructions here",
      ].join("\n"),
      "utf8",
    );

    const loaded = await loadProjectInstructions(repo);
    expect(loaded.agentsMd).toContain("Follow KISS.");
    expect(loaded.rules).toEqual([{ name: "code.md", content: "No any." }]);
    expect(loaded.skills).toEqual([
      {
        name: "qa-check",
        description: "Run full QA checks on the project.",
        path: ".agents/skills/qa-check/SKILL.md",
      },
    ]);
  });

  it("returns empty rules and skills when AGENTS.md and .agents do not exist", async () => {
    const repo = await makeTempDir();
    const loaded = await loadProjectInstructions(repo);
    expect(loaded.agentsMd).toBeUndefined();
    expect(loaded.rules).toEqual([]);
    expect(loaded.skills).toEqual([]);
  });
});
