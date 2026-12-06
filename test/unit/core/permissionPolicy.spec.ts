import { describe, expect, it } from "bun:test";
import { evaluatePermission } from "../../../src/core/permissionPolicy.ts";

describe("TU-02 / TU-03 / TU-11: permissionPolicy", () => {
  const repoRoot = "/tmp/my-repo";

  it("TU-02: defaults to 'ask' mode (reads allowed, writes and shell require confirmation)", () => {
    expect(evaluatePermission("readFile", { path: "src/main.ts" }, repoRoot).outcome).toBe("allow");
    expect(evaluatePermission("gitTool", { action: "status" }, repoRoot).outcome).toBe("allow");
    expect(evaluatePermission("editFile", { path: "src/main.ts" }, repoRoot).outcome).toBe(
      "require_confirmation",
    );
    expect(evaluatePermission("runCommand", { command: "bun test" }, repoRoot).outcome).toBe(
      "require_confirmation",
    );
  });

  it("supports 'auto-edit' (writes allowed, shell asks) and 'autonomous' (safe writes & tests allowed)", () => {
    expect(evaluatePermission("editFile", { path: "src/main.ts" }, repoRoot, "auto-edit").outcome).toBe("allow");
    expect(evaluatePermission("runCommand", { command: "bun test" }, repoRoot, "auto-edit").outcome).toBe(
      "require_confirmation",
    );

    expect(evaluatePermission("editFile", { path: "src/main.ts" }, repoRoot, "autonomous").outcome).toBe("allow");
    expect(evaluatePermission("runCommand", { command: "bun test" }, repoRoot, "autonomous").outcome).toBe("allow");
  });

  it("TU-03: always requires confirmation for destructive commands, git push, and outside workspace in all modes", () => {
    for (const mode of ["ask", "auto-edit", "autonomous"] as const) {
      const rmDecision = evaluatePermission("runCommand", { command: "rm -rf ./dist" }, repoRoot, mode);
      expect(rmDecision.outcome).toBe("require_confirmation");
      expect(rmDecision.isDestructive).toBe(true);

      const pushDecision = evaluatePermission("runCommand", { command: "git push origin main" }, repoRoot, mode);
      expect(pushDecision.outcome).toBe("require_confirmation");
      expect(pushDecision.isDestructive).toBe(true);

      expect(evaluatePermission("gitTool", { action: "push", args: ["origin", "main"] }, repoRoot, mode).outcome).toBe(
        "require_confirmation",
      );
      expect(evaluatePermission("readFile", { path: "/etc/passwd" }, repoRoot, mode).outcome).toBe(
        "require_confirmation",
      );
    }
  });

  it("TU-11: inspects compound commands (&&, ;, |) and subshells", () => {
    expect(
      evaluatePermission("runCommand", { command: "bun test && git push origin main" }, repoRoot, "autonomous").outcome,
    ).toBe("require_confirmation");
    expect(
      evaluatePermission("runCommand", { command: "echo ok; rm -rf /tmp/x" }, repoRoot, "autonomous").outcome,
    ).toBe("require_confirmation");
    expect(
      evaluatePermission("runCommand", { command: "echo $(whoami)" }, repoRoot, "autonomous").outcome,
    ).toBe("require_confirmation");
    expect(
      evaluatePermission("runCommand", { command: "bun run typecheck && bun test" }, repoRoot, "autonomous").outcome,
    ).toBe("allow");
  });
});
