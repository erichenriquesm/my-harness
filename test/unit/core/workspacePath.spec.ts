import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WorkspaceBoundaryError } from "../../../src/core/errors.ts";
import { isInsideWorkspace, resolveWorkspacePath } from "../../../src/core/workspacePath.ts";

describe("TU-01: resolveWorkspacePath", () => {
  const repoRoot = "/tmp/my-repo";

  it("allows relative and nested paths inside repoRoot", () => {
    const canonicalRoot = path.join(fs.realpathSync("/tmp"), "my-repo");
    expect(resolveWorkspacePath(repoRoot, "src/main.ts")).toBe(path.join(canonicalRoot, "src/main.ts"));
    expect(resolveWorkspacePath(repoRoot, ".")).toBe(canonicalRoot);
    expect(isInsideWorkspace(repoRoot, "package.json")).toBe(true);
  });

  it("throws WorkspaceBoundaryError on parent directory traversal", () => {
    expect(() => resolveWorkspacePath(repoRoot, "../secrets.txt")).toThrow(WorkspaceBoundaryError);
    expect(() => resolveWorkspacePath(repoRoot, "src/../../etc/passwd")).toThrow(WorkspaceBoundaryError);
  });

  it("throws WorkspaceBoundaryError on absolute paths outside repoRoot", () => {
    expect(() => resolveWorkspacePath(repoRoot, "/etc/passwd")).toThrow(WorkspaceBoundaryError);
    expect(isInsideWorkspace(repoRoot, "/etc/passwd")).toBe(false);
  });

  it("rejects NUL characters in paths before filesystem resolution", () => {
    expect(() => resolveWorkspacePath(repoRoot, "new/invalid\0name.txt")).toThrow("NUL characters");
  });

  it("rejects symlinks that resolve outside for existing and new targets", () => {
    const { root, outside, cleanup } = createWorkspace();
    try {
      fs.writeFileSync(path.join(outside, "secret.txt"), "secret");
      fs.symlinkSync(outside, path.join(root, "escape"), "dir");

      expect(() => resolveWorkspacePath(root, "escape/secret.txt")).toThrow(WorkspaceBoundaryError);
      expect(() => resolveWorkspacePath(root, "escape/new/file.txt")).toThrow(WorkspaceBoundaryError);
    } finally {
      cleanup();
    }
  });

  it("allows internal symlinks and new paths below them", () => {
    const { root, cleanup } = createWorkspace();
    try {
      fs.mkdirSync(path.join(root, "actual"));
      fs.writeFileSync(path.join(root, "actual", "file.txt"), "inside");
      fs.symlinkSync(path.join(root, "actual"), path.join(root, "alias"), "dir");

      const canonicalRoot = fs.realpathSync(root);
      expect(resolveWorkspacePath(root, "alias/file.txt")).toBe(path.join(canonicalRoot, "actual", "file.txt"));
      expect(resolveWorkspacePath(root, "alias/new/file.txt")).toBe(path.join(canonicalRoot, "actual", "new", "file.txt"));
    } finally {
      cleanup();
    }
  });

  it("allows internal paths whose names begin with two dots", () => {
    const { root, cleanup } = createWorkspace();
    try {
      const target = path.join(root, "..cache");
      fs.mkdirSync(target);
      fs.symlinkSync(target, path.join(root, "alias"), "dir");

      expect(resolveWorkspacePath(root, "alias/file.txt")).toBe(path.join(fs.realpathSync(target), "file.txt"));
    } finally {
      cleanup();
    }
  });

  it("rejects broken symlinks that could redirect a future write", () => {
    const { root, cleanup } = createWorkspace();
    try {
      fs.symlinkSync("/outside/not-created", path.join(root, "broken"));
      expect(() => resolveWorkspacePath(root, "broken/file.txt")).toThrow(WorkspaceBoundaryError);
    } finally {
      cleanup();
    }
  });
});

function createWorkspace(): { root: string; outside: string; cleanup: () => void } {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "workspace-path-"));
  const root = path.join(parent, "workspace");
  const outside = path.join(parent, "outside");
  fs.mkdirSync(root);
  fs.mkdirSync(outside);
  return { root, outside, cleanup: () => fs.rmSync(parent, { recursive: true, force: true }) };
}
