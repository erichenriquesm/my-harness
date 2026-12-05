import { describe, expect, it } from "bun:test";
import { WorkspaceBoundaryError } from "../../../src/core/errors.ts";
import { isInsideWorkspace, resolveWorkspacePath } from "../../../src/core/workspacePath.ts";

describe("TU-01: resolveWorkspacePath", () => {
  const repoRoot = "/tmp/my-repo";

  it("allows relative and nested paths inside repoRoot", () => {
    expect(resolveWorkspacePath(repoRoot, "src/main.ts")).toBe("/tmp/my-repo/src/main.ts");
    expect(resolveWorkspacePath(repoRoot, ".")).toBe("/tmp/my-repo");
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
});
