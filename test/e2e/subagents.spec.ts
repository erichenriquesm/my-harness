import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { handleSlashCommand } from "../../src/cli/slashCommands.ts";
import { runCli } from "../../src/main.ts";
import { JsonSessionStore } from "../../src/storage/jsonSessionStore.ts";
import { FakeLlmProvider } from "../fakes/index.ts";

const tempDirs: string[] = [];

async function makeTempDir(prefix = "harness-e2e-sub-"): Promise<string> {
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

describe("E2E-04 / E2E-05: Subagents Orchestration CLI", () => {
  it("E2E-04: coordinator defines agent, orchestrates parallel subagents, and consolidates findings", async () => {
    const repo = await makeTempDir("harness-repo-");
    const home = await makeTempDir("harness-home-");
    await fs.writeFile(path.join(repo, "a.ts"), "export const a = 1;\n", "utf8");
    await fs.writeFile(path.join(repo, "b.ts"), "export const b = 2;\n", "utf8");

    const llm = new FakeLlmProvider([
      // 1. Coordinator calls defineAgent
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [
            {
              id: "tc1",
              name: "defineAgent",
              args: {
                name: "reader",
                description: "Read-only analyst",
                systemPrompt: "Read the requested file and summarize.",
                allowedTools: ["readFile"],
              },
            },
          ],
          finishReason: "TOOL_CALLS",
          usage: { promptTokens: 40, completionTokens: 20, totalTokens: 60 },
        },
      ],
      // 2. Coordinator calls orchestrateAgents with 2 parallel tasks
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [
            {
              id: "tc2",
              name: "orchestrateAgents",
              args: {
                tasks: [
                  { agentName: "reader", prompt: "Inspect a.ts" },
                  { agentName: "reader", prompt: "Inspect b.ts" },
                ],
              },
            },
          ],
          finishReason: "TOOL_CALLS",
          usage: { promptTokens: 60, completionTokens: 20, totalTokens: 80 },
        },
      ],
      // 3. Subagent 1 finishes
      async () => [
        {
          type: "turn_complete",
          content: "a.ts exports const a = 1.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 20, completionTokens: 10, totalTokens: 30 },
        },
      ],
      // 4. Subagent 2 finishes
      async () => [
        {
          type: "turn_complete",
          content: "b.ts exports const b = 2.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 20, completionTokens: 10, totalTokens: 30 },
        },
      ],
      // 5. Coordinator consolidates
      async () => [
        { type: "text_delta", text: "Both a.ts and b.ts were analyzed." },
        {
          type: "turn_complete",
          content: "Both a.ts and b.ts were analyzed.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 100, completionTokens: 15, totalTokens: 115 },
        },
      ],
    ]);

    const exitCode = await runCli(["--non-interactive", "analyze a.ts and b.ts in parallel"], {
      cwd: repo,
      env: {
        GEMINI_API_KEY: "AIzaFakeKey1234567890",
        HARNESS_MODEL: "gemini-3.5-flash-lite",
        HARNESS_HOME: home,
        NO_COLOR: "1",
      },
      llmProvider: llm,
    });

    expect(exitCode).toBe(0);
    const store = new JsonSessionStore(home);
    const saved = await store.findLatest(await fs.realpath(repo));
    expect(saved?.agentDefinitions?.length).toBe(1);
    expect(saved?.subagents?.length).toBe(2);
  });

  it("E2E-05: blocks destructive command inside subagent in non-interactive mode and records refusal", async () => {
    const repo = await makeTempDir("harness-repo-");
    const home = await makeTempDir("harness-home-");

    const llm = new FakeLlmProvider([
      // 1. Coordinator invokes ad-hoc subagent
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [
            {
              id: "tc1",
              name: "invokeAgent",
              args: {
                role: "deployer",
                systemPrompt: "Deploy changes.",
                prompt: "Push to origin main",
              },
            },
          ],
          finishReason: "TOOL_CALLS",
          usage: { promptTokens: 40, completionTokens: 15, totalTokens: 55 },
        },
      ],
      // 2. Subagent tries git push -> blocked by SerializedApprovalPrompter
      async () => [
        {
          type: "turn_complete",
          content: "",
          toolCalls: [{ id: "sub_tc1", name: "runCommand", args: { command: "git push origin main" } }],
          finishReason: "TOOL_CALLS",
          usage: { promptTokens: 30, completionTokens: 10, totalTokens: 40 },
        },
      ],
      // 3. Subagent sees PERMISSION_DENIED and reports back
      async (input) => {
        const denied = input.messages.some((m) => m.role === "tool" && m.content.includes("PERMISSION_DENIED"));
        expect(denied).toBe(true);
        return [
          {
            type: "turn_complete",
            content: "Push was blocked by user policy.",
            toolCalls: [],
            finishReason: "STOP",
            usage: { promptTokens: 40, completionTokens: 10, totalTokens: 50 },
          },
        ];
      },
      // 4. Coordinator finishes
      async () => [
        { type: "text_delta", text: "Subagent could not push." },
        {
          type: "turn_complete",
          content: "Subagent could not push.",
          toolCalls: [],
          finishReason: "STOP",
          usage: { promptTokens: 70, completionTokens: 10, totalTokens: 80 },
        },
      ],
    ]);

    const exitCode = await runCli(["--non-interactive", "deploy changes"], {
      cwd: repo,
      env: {
        GEMINI_API_KEY: "AIzaFakeKey1234567890",
        HARNESS_MODEL: "gemini-3.5-flash-lite",
        HARNESS_HOME: home,
        NO_COLOR: "1",
      },
      llmProvider: llm,
    });

    expect(exitCode).toBe(0);
    const store = new JsonSessionStore(home);
    const saved = await store.findLatest(await fs.realpath(repo));
    expect(saved?.subagents?.[0]?.summary).toBe("Push was blocked by user policy.");

    // Verify user can transition into the subagent and back to main
    const out = new Writable({ write(_c, _e, cb) { cb(); } }) as unknown as NodeJS.WriteStream;
    const focused = await handleSlashCommand(`/agent ${saved!.subagents![0]!.id}`, {
      session: saved!,
      contextWindowTokens: 10000,
      sessionStore: store,
      stdout: out,
    });
    expect(focused.session.activeAgentId).toBe(saved!.subagents![0]!.id);

    const back = await handleSlashCommand("/back", {
      session: focused.session,
      contextWindowTokens: 10000,
      sessionStore: store,
      stdout: out,
    });
    expect(back.session.activeAgentId).toBeNull();
  });
});
