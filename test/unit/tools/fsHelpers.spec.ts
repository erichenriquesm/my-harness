import { describe, expect, it } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadIgnoredPatterns } from "../../../src/tools/fsHelpers.ts";

describe("loadIgnoredPatterns", () => {
  it("does not read a .gitignore symlink that points outside the workspace", async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), "gitignore-boundary-"));
    const workspace = path.join(parent, "workspace");
    const external = path.join(parent, "external.gitignore");
    await fs.mkdir(workspace);
    await fs.writeFile(external, "outside-secret-pattern\n");
    await fs.symlink(external, path.join(workspace, ".gitignore"));

    try {
      expect(await loadIgnoredPatterns(workspace)).toEqual([]);
    } finally {
      await fs.rm(parent, { recursive: true, force: true });
    }
  });
});
