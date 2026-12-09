import { CLEAR_CURRENT_LINE } from "../../../src/cli/terminalSequences.ts";
import { describe, expect, it } from "bun:test";
import { Writable } from "node:stream";
import { formatReplWelcome } from "../../../src/cli/replRunner.ts";
import { TerminalRenderer } from "../../../src/cli/terminalRenderer.ts";

function makeCaptureStream(): { stream: NodeJS.WriteStream; getOutput: () => string } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(String(chunk));
      cb();
    },
  }) as unknown as NodeJS.WriteStream;
  return { stream, getOutput: () => chunks.join("") };
}

describe("TerminalRenderer transient status", () => {
  it("clears Thinking and Running transient lines before rendering final output in TTY", () => {
    const out = makeCaptureStream();
    const err = makeCaptureStream();
    const renderer = new TerminalRenderer({
      stdout: out.stream,
      stderr: err.stream,
      noColor: true,
      isTTY: true,
    });

    renderer.onThinkingStart();
    expect(out.getOutput()).toContain("Thinking...");
    expect(out.getOutput()).not.toContain("🧠");

    renderer.onTextDelta("Hello world!");
    renderer.finishTurn();

    const text = out.getOutput();
    // Should have cleared the transient line with carriage return and the named ANSI line-clear sequence before printing "Hello world!"
    expect(text).toContain(`\r${CLEAR_CURRENT_LINE}\n◆ Hello world!`);
    expect(text).not.toContain("Thinking...Hello world!");

    renderer.onRetry({ attempt: 1, maxAttempts: 3, delayMs: 2500, reason: "Quota exceeded. Please retry in 2.5s." });
    expect(out.getOutput()).toContain("[retry 1/3] retrying in 2.5s");
    renderer.clearTransient();

    // Also verify tool running transient spinner is cleared before tool result
    const out2 = makeCaptureStream();
    const renderer2 = new TerminalRenderer({
      stdout: out2.stream,
      stderr: err.stream,
      noColor: true,
      isTTY: true,
    });

    renderer2.onToolStart("runCommand", { command: "bun test" });
    expect(out2.getOutput()).toContain("Running runCommand...");
    renderer2.onToolResult({ toolCallId: "1", toolName: "runCommand", ok: true, output: "ok" });
    expect(out2.getOutput()).toContain(`\r${CLEAR_CURRENT_LINE}  └─ ✔ SUCCESS runCommand`);
  });

  it("does not emit transient spinner noise when stdout is not a TTY", () => {
    const out = makeCaptureStream();
    const err = makeCaptureStream();
    const renderer = new TerminalRenderer({
      stdout: out.stream,
      stderr: err.stream,
      noColor: true,
      isTTY: false,
    });

    renderer.onThinkingStart();
    renderer.onTextDelta("Clean answer");
    renderer.finishTurn();

    expect(out.getOutput()).toBe("\nClean answer\n");
  });

  it("formats Claude Code-style REPL welcome banner with session and context window", () => {
    const banner = formatReplWelcome({
      session: {
        id: "ses_1",
        repoRoot: "/tmp/my-repo",
        model: "gemini-3.5-flash-lite",
        reasoningEffort: "auto",
        messages: [],
        plan: null,
        tokenUsage: { promptTokens: 2500, completionTokens: 500, totalTokens: 3000, lastPromptTokens: 2500 },
        updatedAt: "2026-12-05T21:00:00Z",
      },
      contextWindowTokens: 1_000_000,
      gitBranch: "main",
      useColor: false,
    });

    expect(banner).toContain("my-harness");
    expect(banner).toContain("ses_1");
    expect(banner).toContain("gemini-3.5-flash-lite");
    expect(banner).toContain("2,500 / 1,000,000 tokens (0.3%)");
    expect(banner).toContain("/tmp/my-repo (main)");

    const freshBanner = formatReplWelcome({
      session: {
        id: "ses_2",
        repoRoot: "/tmp/my-repo",
        model: "gemini-3.5-flash-lite",
        reasoningEffort: "auto",
        messages: [],
        plan: null,
        tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, lastPromptTokens: 0 },
        updatedAt: "2026-12-05T21:00:00Z",
      },
      contextWindowTokens: 1_000_000,
      gitBranch: "main",
      useColor: false,
      projectInstructions: {
        agentsMd: "Follow strict TypeScript.",
        rules: [{ name: "r.md", content: "No else." }],
        skills: [{ name: "s", description: "Skill", path: ".agents/skills/s/SKILL.md" }],
      },
      toolDefinitionsChars: 4000,
    });
    expect(freshBanner).toContain("Context:   ~");
    expect(freshBanner).toContain("Loaded:    AGENTS.md · 1 rule(s) · 1 skill(s)");
  });
});
