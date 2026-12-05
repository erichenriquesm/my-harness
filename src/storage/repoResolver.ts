import crypto from "node:crypto";
import fs from "node:fs/promises";

export async function resolveRepoRoot(cwd: string): Promise<string> {
  try {
    const proc = Bun.spawn(["git", "rev-parse", "--show-toplevel"], {
      cwd,
      stdout: "pipe",
      stderr: "pipe",
    });
    const exitCode = await proc.exited;
    if (exitCode === 0) {
      const stdout = (await new Response(proc.stdout).text()).trim();
      if (stdout.length > 0) {
        return await fs.realpath(stdout);
      }
    }
  } catch {
    // Fallback to realpath(cwd) when git is unavailable or directory is not a git repo.
  }

  return await fs.realpath(cwd);
}

export function computeRepoHash(repoRoot: string): string {
  return crypto.createHash("sha256").update(repoRoot).digest("hex").slice(0, 16);
}
