import fs from "node:fs";
import path from "node:path";
import { getSystemErrorName } from "node:util";
import { resolveWorkspacePath } from "../core/workspacePath.ts";
import type { RelativeWorkspaceFs, WorkspaceFilePath } from "./types/workspaceFileAccess.ts";

const { O_RDONLY, O_CREAT, O_DIRECTORY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
const FILE_MODE = 0o666;
const DIRECTORY_MODE = 0o777;

export async function withWorkspaceFile<T>(
  request: WorkspaceFilePath,
  flags: number,
  operation: (descriptor: number) => T,
): Promise<T> {
  const resolved = resolveWorkspacePath(request.repoRoot, request.targetPath);
  const root = fs.realpathSync(request.repoRoot);
  const relative = path.relative(root, resolved);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error("Workspace file path must name a file beneath the workspace root.");
  }

  const native = await loadNativeWorkspaceFs();
  let descriptor: number | undefined;
  try {
    const openFlags = flags | (O_NOFOLLOW ?? 0) | (O_NONBLOCK ?? 0);
    descriptor = native ? openRelative(native, root, relative, openFlags) : openPortable(request, resolved, openFlags);
    if (!fs.fstatSync(descriptor).isFile()) throw new Error("Workspace file path must name a regular file.");
    return operation(descriptor);
  } finally {
    try {
      if (descriptor !== undefined) fs.closeSync(descriptor);
    } finally {
      native?.close();
    }
  }
}

async function loadNativeWorkspaceFs(): Promise<RelativeWorkspaceFs | undefined> {
  if (process.platform !== "darwin" && process.platform !== "linux") return undefined;
  const { loadRelativeWorkspaceFs } = await import("./relativeWorkspaceFs.ts");
  return loadRelativeWorkspaceFs();
}

function openRelative(native: RelativeWorkspaceFs, root: string, relative: string, flags: number): number {
  const segments = relative.split(path.sep);
  const name = segments.pop()!;
  let directory = fs.openSync(root, O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
  try {
    for (const segment of segments) {
      const parent = directory;
      directory = openDirectory(native, parent, segment, (flags & O_CREAT) !== 0);
      fs.closeSync(parent);
    }
    const descriptor = native.open(directory, cString(name), flags, (flags & O_CREAT) !== 0 ? FILE_MODE : 0);
    if (descriptor < 0) throw nativeError(native, name);
    return descriptor;
  } finally {
    fs.closeSync(directory);
  }
}

function openDirectory(native: RelativeWorkspaceFs, parent: number, name: string, create: boolean): number {
  const flags = O_RDONLY | O_DIRECTORY | O_NOFOLLOW;
  const encoded = cString(name);
  let fd = native.open(parent, encoded, flags, 0);
  if (fd < 0 && create && getSystemErrorName(-native.errno()) === "ENOENT") {
    if (native.mkdir(parent, encoded, DIRECTORY_MODE) < 0 && getSystemErrorName(-native.errno()) !== "EEXIST") {
      throw nativeError(native, name);
    }
    fd = native.open(parent, encoded, flags, 0);
  }
  if (fd < 0) throw nativeError(native, name);
  return fd;
}

function openPortable(request: WorkspaceFilePath, resolved: string, flags: number): number {
  if ((flags & O_CREAT) === 0) return fs.openSync(resolved, flags);

  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  return fs.openSync(resolveWorkspacePath(request.repoRoot, request.targetPath), flags, FILE_MODE);
}

function cString(name: string): Buffer {
  return Buffer.from(`${name}\0`);
}

function nativeError(native: RelativeWorkspaceFs, name: string): NodeJS.ErrnoException {
  const code = getSystemErrorName(-native.errno());
  return Object.assign(new Error(`${code}: Could not open workspace entry "${name}".`), { code });
}
