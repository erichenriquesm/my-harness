import fs from "node:fs/promises";
import path from "node:path";
import type { ProjectInstructions, ProjectRule, SkillSummary } from "../core/types.ts";

const MAX_RULE_BYTES = 24_000;

function truncateUtf8(content: string, maxBytes: number): string {
  if (Buffer.byteLength(content, "utf8") <= maxBytes) return content.trim();
  const sliced = Buffer.from(content, "utf8").subarray(0, maxBytes).toString("utf8");
  return `${sliced.trimEnd()}\n... [truncated at ${maxBytes} bytes]`;
}

export function parseSkillFrontmatter(
  rawContent: string,
  fallbackName: string,
): { readonly name: string; readonly description: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(rawContent);
  if (!match || !match[1]) {
    return { name: fallbackName, description: "No description provided." };
  }

  const lines = match[1].split(/\r?\n/);
  let name = fallbackName;
  let description = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const nameMatch = /^name:\s*(.+)$/.exec(line);
    if (nameMatch?.[1]) {
      name = nameMatch[1].trim().replace(/^["']|["']$/g, "");
      continue;
    }

    const descMatch = /^description:\s*(.*)$/.exec(line);
    if (!descMatch) continue;

    const rest = (descMatch[1] ?? "").trim();
    if (rest === ">-" || rest === ">" || rest === "|-" || rest === "|") {
      const folded: string[] = [];
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1] ?? "";
        if (!/^\s+/.test(nextLine)) break;
        i += 1;
        folded.push(nextLine.trim());
      }
      description = folded.join(" ");
      continue;
    }

    description = rest.replace(/^["']|["']$/g, "");
  }

  return {
    name: name.length > 0 ? name : fallbackName,
    description: description.length > 0 ? description : "No description provided.",
  };
}

async function readOptionalFile(filePath: string): Promise<string | undefined> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const trimmed = raw.trim();
    return trimmed.length > 0 ? truncateUtf8(trimmed, MAX_RULE_BYTES) : undefined;
  } catch {
    return undefined;
  }
}

async function loadRules(repoRoot: string): Promise<readonly ProjectRule[]> {
  const rulesDir = path.join(repoRoot, ".agents", "rules");
  let entries: string[];
  try {
    entries = await fs.readdir(rulesDir);
  } catch {
    return [];
  }

  entries.sort();
  const rules: ProjectRule[] = [];
  for (const entry of entries) {
    if (!entry.endsWith(".md")) continue;
    const content = await readOptionalFile(path.join(rulesDir, entry));
    if (content) {
      rules.push({ name: entry, content });
    }
  }
  return rules;
}

async function loadSkills(repoRoot: string): Promise<readonly SkillSummary[]> {
  const skillsDir = path.join(repoRoot, ".agents", "skills");
  let entries: string[];
  try {
    entries = await fs.readdir(skillsDir);
  } catch {
    return [];
  }

  entries.sort();
  const skills: SkillSummary[] = [];
  for (const entry of entries) {
    const skillFile = path.join(skillsDir, entry, "SKILL.md");
    try {
      const raw = await fs.readFile(skillFile, "utf8");
      const { name, description } = parseSkillFrontmatter(raw, entry);
      skills.push({
        name,
        description,
        path: `.agents/skills/${entry}/SKILL.md`,
      });
    } catch {
      // Skip directories without a readable SKILL.md.
    }
  }
  return skills;
}

export async function loadProjectInstructions(repoRoot: string): Promise<ProjectInstructions> {
  const [agentsMd, rules, skills] = await Promise.all([
    readOptionalFile(path.join(repoRoot, "AGENTS.md")),
    loadRules(repoRoot),
    loadSkills(repoRoot),
  ]);

  return { agentsMd, rules, skills };
}
