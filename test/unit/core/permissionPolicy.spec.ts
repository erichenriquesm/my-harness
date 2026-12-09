import { describe, expect, it } from "bun:test";
import { evaluatePermission } from "../../../src/core/permissionPolicy.ts";
import type { TestPermissionInput } from "../../types/permissionPolicy.ts";

const REPO_ROOT = "/tmp/my-repo";

function evaluate(input: TestPermissionInput) {
  return evaluatePermission({ ...input, repoRoot: REPO_ROOT });
}

describe("TU-02 / TU-03 / TU-11: permissionPolicy", () => {
  it("TU-02: defaults to 'ask' mode (reads allowed, writes and shell require confirmation)", () => {
    expect(evaluate({ toolName: "readFile", args: { path: "src/main.ts" } }).outcome).toBe("allow");
    expect(evaluate({ toolName: "gitTool", args: { action: "status" } }).outcome).toBe("allow");
    expect(evaluate({ toolName: "editFile", args: { path: "src/main.ts" } }).outcome).toBe("require_confirmation");
    expect(evaluate({ toolName: "runCommand", args: { command: "bun test" } }).outcome).toBe("require_confirmation");
  });

  it("supports 'auto-edit' (writes allowed, shell asks) and 'autonomous' (safe writes & tests allowed)", () => {
    expect(evaluate({ toolName: "editFile", args: { path: "src/main.ts" }, mode: "auto-edit" }).outcome).toBe("allow");
    expect(evaluate({ toolName: "runCommand", args: { command: "bun test" }, mode: "auto-edit" }).outcome).toBe("require_confirmation");
    expect(evaluate({ toolName: "editFile", args: { path: "src/main.ts" }, mode: "autonomous" }).outcome).toBe("allow");
    expect(evaluate({ toolName: "runCommand", args: { command: "bun test" }, mode: "autonomous" }).outcome).toBe("allow");
  });

  it("TU-03: always requires confirmation for destructive commands, git push, and outside workspace in all modes", () => {
    for (const mode of ["ask", "auto-edit", "autonomous"] as const) {
      const rmDecision = evaluate({ toolName: "runCommand", args: { command: "rm -rf ./dist" }, mode });
      expect(rmDecision.outcome).toBe("require_confirmation");
      expect(rmDecision.isDestructive).toBe(true);

      const pushDecision = evaluate({ toolName: "runCommand", args: { command: "git push origin main" }, mode });
      expect(pushDecision.outcome).toBe("require_confirmation");
      expect(pushDecision.isDestructive).toBe(true);

      expect(evaluate({ toolName: "gitTool", args: { action: "push", args: ["origin", "main"] }, mode }).outcome)
        .toBe("require_confirmation");
      expect(evaluate({ toolName: "readFile", args: { path: "/etc/passwd" }, mode }).outcome).toBe("require_confirmation");
    }
  });

  it("TU-11: inspects compound commands (&&, ;, |) and subshells", () => {
    expect(evaluate({ toolName: "runCommand", args: { command: "bun test && git push origin main" }, mode: "autonomous" }).outcome)
      .toBe("require_confirmation");
    expect(evaluate({ toolName: "runCommand", args: { command: "echo ok; rm -rf /tmp/x" }, mode: "autonomous" }).outcome)
      .toBe("require_confirmation");
    expect(evaluate({ toolName: "runCommand", args: { command: "echo $(whoami)" }, mode: "autonomous" }).outcome)
      .toBe("require_confirmation");
    expect(evaluate({ toolName: "runCommand", args: { command: "bun run typecheck && bun test" }, mode: "autonomous" }).outcome)
      .toBe("allow");
  });
});
