import { describe, expect, it } from "bun:test";
import { buildSystemPrompt } from "../../../src/core/systemPrompt.ts";

describe("buildSystemPrompt with projectInstructions", () => {
  it("injects AGENTS.md, .agents/rules, and progressive-disclosure .agents/skills", () => {
    const prompt = buildSystemPrompt({
      repoRoot: "/tmp/repo",
      gitBranch: "main",
      plan: null,
      projectInstructions: {
        agentsMd: "Always run bun test before finishing.",
        rules: [{ name: "style.md", content: "Use TypeScript strict mode." }],
        skills: [
          {
            name: "deploy",
            description: "Deploy workflow",
            path: ".agents/skills/deploy/SKILL.md",
          },
        ],
      },
    });

    expect(prompt).toContain("AGENTS.md");
    expect(prompt).toContain("Always run bun test before finishing.");
    expect(prompt).toContain("### style.md");
    expect(prompt).toContain("Use TypeScript strict mode.");
    expect(prompt).toContain("**deploy** (.agents/skills/deploy/SKILL.md): Deploy workflow");
  });
});
