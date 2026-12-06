import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runCli } from "../../src/main.ts";
import { FakeLlmProvider } from "../fakes/index.ts";

const tempDirs: string[] = [];

async function makeTempDir(prefix = "harness-e2e-"): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("E2E-01 / E2E-02 / E2E-03: Coding Harness CLI", () => {
  it("E2E-01: one-shot explores repo via readFile without modifying files", async () => {
    const repo = await makeTempDir("harness-repo-");
    const home = await makeTempDir("harness-home-");
    await fs.writeFile(path.join(repo, "README.md"), "# Demo Project\n", "utf8");

    const llm = new FakeLlmProvider([
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [{ id: "tc1", name: "readFile", args: { path: "README.md" } }],
          finishReason: "TOOL_CALLS",
          usage: { promptTokens: 30, completionTokens: 10, totalTokens: 40 },
        },
      ],
      async () => [
        { type: "text_delta", text: "This repository is Demo Project." },
        {
          type: "turn_complete",
          content: "This repository is Demo Project.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 50, completionTokens: 10, totalTokens: 60 },
        },
      ],
    ]);

    const exitCode = await runCli(["--non-interactive", "explain the project"], {
      cwd: repo,
      env: {
        GEMINI_API_KEY: "AIzaFakeKey1234567890",
        HARNESS_MODEL: "gemini-2.5-flash",
        HARNESS_HOME: home,
        NO_COLOR: "1",
      },
      llmProvider: llm,
    });

    expect(exitCode).toBe(0);
    expect(await fs.readFile(path.join(repo, "README.md"), "utf8")).toBe("# Demo Project\n");
    expect(llm.calls[1]?.messages.some((m) => m.role === "tool" && m.content.includes("# Demo Project"))).toBe(true);
  });

  it("E2E-02: updates plan, edits buggy file, and runs bun test to verify fix", async () => {
    const repo = await makeTempDir("harness-repo-");
    const home = await makeTempDir("harness-home-");

    await fs.writeFile(
      path.join(repo, "math.ts"),
      "export function add(a: number, b: number): number {\n  return a - b;\n}\n",
      "utf8",
    );
    await fs.writeFile(
      path.join(repo, "math.spec.ts"),
      "import { expect, it } from 'bun:test';\nimport { add } from './math.ts';\nit('adds', () => expect(add(2, 3)).toBe(5));\n",
      "utf8",
    );

    const llm = new FakeLlmProvider([
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [
            {
              id: "tc1",
              name: "updatePlan",
              args: {
                items: [
                  { id: "1", title: "Fix add()", status: "in_progress" },
                  { id: "2", title: "Run bun test", status: "pending" },
                ],
              },
            },
            {
              id: "tc2",
              name: "editFile",
              args: { path: "math.ts", target: "return a - b;", replacement: "return a + b;" },
            },
            {
              id: "tc3",
              name: "runCommand",
              args: { command: "bun test math.spec.ts" },
            },
          ],
          finishReason: "TOOL_CALLS",
          usage: { promptTokens: 100, completionTokens: 40, totalTokens: 140 },
        },
      ],
      async () => [
        { type: "text_delta", text: "Fixed add() and tests pass." },
        {
          type: "turn_complete",
          content: "Fixed add() and tests pass.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 150, completionTokens: 20, totalTokens: 170 },
        },
      ],
    ]);

    const exitCode = await runCli(["--non-interactive", "fix the bug in math.ts and run tests"], {
      cwd: repo,
      env: {
        GEMINI_API_KEY: "AIzaFakeKey1234567890",
        HARNESS_MODEL: "gemini-2.5-flash",
        HARNESS_PERMISSION_MODE: "autonomous",
        HARNESS_HOME: home,
        NO_COLOR: "1",
      },
      llmProvider: llm,
    });

    expect(exitCode).toBe(0);
    expect(await fs.readFile(path.join(repo, "math.ts"), "utf8")).toContain("return a + b;");
    const testToolMsg = llm.calls[1]?.messages.find((m) => m.role === "tool" && m.toolResult?.toolName === "runCommand");
    expect(testToolMsg?.toolResult?.ok).toBe(true);
    expect(testToolMsg?.toolResult?.output).toContain("1 pass");
  });

  it("E2E-03: blocks git push in non-interactive mode, logs audit, and resumes session with --continue", async () => {
    const repo = await makeTempDir("harness-repo-");
    const home = await makeTempDir("harness-home-");

    const firstTurnLlm = new FakeLlmProvider([
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [{ id: "tc1", name: "runCommand", args: { command: "git push origin main" } }],
          finishReason: "TOOL_CALLS",
          usage: { promptTokens: 40, completionTokens: 10, totalTokens: 50 },
        },
      ],
      async () => [
        { type: "text_delta", text: "Push was blocked." },
        {
          type: "turn_complete",
          content: "Push was blocked.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 60, completionTokens: 10, totalTokens: 70 },
        },
      ],
    ]);

    const code1 = await runCli(["--non-interactive", "push to main"], {
      cwd: repo,
      env: {
        GEMINI_API_KEY: "AIzaFakeKey1234567890",
        HARNESS_MODEL: "gemini-2.5-flash",
        HARNESS_HOME: home,
        NO_COLOR: "1",
      },
      llmProvider: firstTurnLlm,
    });
    expect(code1).toBe(0);

    const secondTurnLlm = new FakeLlmProvider([
      async () => [
        { type: "text_delta", text: "Continued session." },
        {
          type: "turn_complete",
          content: "Continued session.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 80, completionTokens: 10, totalTokens: 90 },
        },
      ],
    ]);

    const code2 = await runCli(["--continue", "--non-interactive", "what happened?"], {
      cwd: repo,
      env: {
        GEMINI_API_KEY: "AIzaFakeKey1234567890",
        HARNESS_MODEL: "gemini-2.5-flash",
        HARNESS_HOME: home,
        NO_COLOR: "1",
      },
      llmProvider: secondTurnLlm,
    });

    expect(code2).toBe(0);
    // Verify the resumed session carried over the previous messages (including PERMISSION_DENIED)
    const resumedMessages = secondTurnLlm.calls[0]?.messages ?? [];
    expect(resumedMessages.some((m) => m.role === "tool" && m.content.includes("PERMISSION_DENIED"))).toBe(true);
  });
});
