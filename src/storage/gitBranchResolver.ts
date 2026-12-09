export async function detectGitBranch(repoRoot: string): Promise<string | undefined> {
  try {
    const proc = Bun.spawn(["git", "rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: repoRoot,
      stdout: "pipe",
      stderr: "ignore",
    });
    if ((await proc.exited) !== 0) return undefined;
    const branch = (await new Response(proc.stdout).text()).trim();
    return branch || undefined;
  } catch {
    return undefined;
  }
}
