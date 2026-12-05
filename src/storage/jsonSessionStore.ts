import fs from "node:fs/promises";
import path from "node:path";
import type { Session, SessionSummary } from "../core/types.ts";
import type { SessionStore } from "../runtime/contracts.ts";
import { computeRepoHash } from "./repoResolver.ts";

export class JsonSessionStore implements SessionStore {
  private readonly sessionsDir: string;

  constructor(harnessHomeDir: string) {
    this.sessionsDir = path.join(harnessHomeDir, "sessions");
  }

  private getRepoDir(repoRoot: string): string {
    return path.join(this.sessionsDir, computeRepoHash(repoRoot));
  }

  private getSessionPath(repoRoot: string, sessionId: string): string {
    const safeId = path.basename(sessionId);
    return path.join(this.getRepoDir(repoRoot), `${safeId}.json`);
  }

  async save(session: Session): Promise<void> {
    const repoDir = this.getRepoDir(session.repoRoot);
    await fs.mkdir(repoDir, { recursive: true });

    const targetPath = this.getSessionPath(session.repoRoot, session.id);
    const tempPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(tempPath, JSON.stringify(session, null, 2), "utf8");
    await fs.rename(tempPath, targetPath);
  }

  async findById(repoRoot: string, sessionId: string): Promise<Session | null> {
    const targetPath = this.getSessionPath(repoRoot, sessionId);
    try {
      const raw = await fs.readFile(targetPath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== "object" || parsed === null) return null;
      return parsed as Session;
    } catch {
      return null;
    }
  }

  async findLatest(repoRoot: string): Promise<Session | null> {
    const summaries = await this.listByRepo(repoRoot);
    const latest = summaries[0];
    if (!latest) return null;
    return await this.findById(repoRoot, latest.id);
  }

  async listByRepo(repoRoot: string): Promise<readonly SessionSummary[]> {
    const repoDir = this.getRepoDir(repoRoot);
    let entries: string[];
    try {
      entries = await fs.readdir(repoDir);
    } catch {
      return [];
    }

    const summaries: SessionSummary[] = [];
    for (const file of entries) {
      if (!file.endsWith(".json")) continue;
      try {
        const raw = await fs.readFile(path.join(repoDir, file), "utf8");
        const parsedUnknown: unknown = JSON.parse(raw);
        if (typeof parsedUnknown !== "object" || parsedUnknown === null) continue;
        const parsed = parsedUnknown as Session;
        if (parsed.repoRoot !== repoRoot) continue;
        summaries.push({
          id: parsed.id,
          repoRoot: parsed.repoRoot,
          model: parsed.model,
          messageCount: parsed.messages.length,
          updatedAt: parsed.updatedAt,
        });
      } catch {
        // Ignore corrupted or partial session files.
      }
    }

    summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return summaries;
  }
}
