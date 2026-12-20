import { dlopen, read } from "bun:ffi";
import type { RelativeWorkspaceFs } from "./types/workspaceFileAccess.ts";

const DARWIN_RESOLVE_BENEATH = 0x1000;
const DARWIN_CLOEXEC = 0x1000000;
const LINUX_CLOEXEC = 0x80000;
const LINUX_OPENAT2 = 437;
const LINUX_ENOSYS = 38;
const LINUX_RESOLVE_NO_MAGICLINKS = 0x02;
const LINUX_RESOLVE_BENEATH = 0x08;

export function loadRelativeWorkspaceFs(): RelativeWorkspaceFs | undefined {
  if (process.platform === "darwin") return loadDarwin();
  if (process.platform !== "linux") return undefined;
  const muslArch = process.arch === "arm64" ? "aarch64" : process.arch === "x64" ? "x86_64" : undefined;
  if (!muslArch) return undefined;

  try {
    return loadLinux("libc.so.6");
  } catch {
    return loadLinux(`libc.musl-${muslArch}.so.1`);
  }
}

function loadDarwin(): RelativeWorkspaceFs {
  const library = dlopen("/usr/lib/libSystem.B.dylib", {
    // Darwin's public openat is variadic. The kernel wrapper takes a fixed mode_t.
    __openat: { args: ["i32", "ptr", "i32", "u16"], returns: "i32" },
    mkdirat: { args: ["i32", "ptr", "u16"], returns: "i32" },
    __error: { args: [], returns: "ptr" },
  });
  return {
    open: (parent, name, flags, mode) => library.symbols.__openat(parent, name, flags | DARWIN_RESOLVE_BENEATH | DARWIN_CLOEXEC, mode),
    mkdir: library.symbols.mkdirat,
    errno: () => read.i32(library.symbols.__error()!),
    close: library.close,
  };
}

function loadLinux(name: string): RelativeWorkspaceFs {
  const library = dlopen(name, {
    syscall: { args: ["i64", "i32", "ptr", "ptr", "u64"], returns: "i64" },
    openat: { args: ["i32", "ptr", "i32", "u32"], returns: "i32" },
    mkdirat: { args: ["i32", "ptr", "u32"], returns: "i32" },
    __errno_location: { args: [], returns: "ptr" },
  });
  const errno = () => read.i32(library.symbols.__errno_location()!);
  return {
    open(parent, name, flags, mode) {
      const openFlags = flags | LINUX_CLOEXEC;
      const how = new BigUint64Array([BigInt(openFlags), BigInt(mode), BigInt(LINUX_RESOLVE_NO_MAGICLINKS | LINUX_RESOLVE_BENEATH)]);
      const fd = Number(library.symbols.syscall(LINUX_OPENAT2, parent, name, how, how.byteLength));
      if (fd >= 0 || errno() !== LINUX_ENOSYS) return fd;
      // Each caller supplies one validated component and O_NOFOLLOW.
      return library.symbols.openat(parent, name, openFlags, mode);
    },
    mkdir: library.symbols.mkdirat,
    errno,
    close: library.close,
  };
}
