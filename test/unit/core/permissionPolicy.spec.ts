import { describe, expect, it } from "bun:test";
import { evaluatePermission } from "../../../src/core/permissionPolicy.ts";

describe("TU-02 / TU-03 / TU-11: permissionPolicy", () => {
  const repoRoot = "/tmp/my-repo";

  it("TU-02: allows reading, editing inside workspace, and running safe local tests", () => {
    expect(evaluatePermission("readFile", { path: "src/main.ts" }, repoRoot).outcome).toBe("allow");
    expect(evaluatePermission("editFile", { path: "src/main.ts" }, repoRoot).outcome).toBe("allow");
    expect(evaluatePermission("runCommand", { command: "bun test" }, repoRoot).outcome).toBe("allow");
    expect(evaluatePermission("gitTool", { action: "status" }, repoRoot).outcome).toBe("allow");
  });

  it("TU-03: requires confirmation for destructive commands, git push, and outside workspace", () => {
    expect(evaluatePermission("runCommand", { command: "rm -rf ./dist" }, repoRoot).outcome).toBe(
      "require_confirmation",
    );
    expect(evaluatePermission("runCommand", { command: "git push origin main" }, repoRoot).outcome).toBe(
      "require_confirmation",
    );
    expect(evaluatePermission("runCommand", { command: "git reset --hard HEAD~1" }, repoRoot).outcome).toBe(
      "require_confirmation",
    );
    expect(evaluatePermission("gitTool", { action: "push", args: ["origin", "main"] }, repoRoot).outcome).toBe(
      "require_confirmation",
    );
    expect(evaluatePermission("readFile", { path: "/etc/passwd" }, repoRoot).outcome).toBe(
      "require_confirmation",
    );
  });

  it("TU-11: inspects compound commands (&&, ;, |) and subshells", () => {
    expect(
      evaluatePermission("runCommand", { command: "bun test && git push origin main" }, repoRoot).outcome,
    ).toBe("require_confirmation");
    expect(
      evaluatePermission("runCommand", { command: "echo ok; rm -rf /tmp/x" }, repoRoot).outcome,
    ).toBe("require_confirmation");
    expect(
      evaluatePermission("runCommand", { command: "echo $(whoami)" }, repoRoot).outcome,
    ).toBe("require_confirmation");
    expect(
      evaluatePermission("runCommand", { command: "bun run typecheck && bun test" }, repoRoot).outcome,
    ).toBe("allow");
  });
});
