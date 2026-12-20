import fs from "node:fs";
import { StringDecoder } from "node:string_decoder";
import type { WorkspaceFileRead } from "./types/workspaceFileAccess.ts";

const MAX_LINES = 400;
const MAX_BYTES = 32 * 1024;
const READ_CHUNK_BYTES = 16 * 1024;
const TRUNCATED = "... [truncated. Pass startLine/endLine to read more.]";

export function readFileExcerpt(fd: number, range: Pick<WorkspaceFileRead, "startLine" | "endLine">): string {
  const formatted: string[] = [];
  let remainingBytes = MAX_BYTES;
  let lineNumber = 0;

  for (const line of readLines(fd, range.startLine)) {
    lineNumber += 1;
    if (lineNumber < range.startLine) continue;
    const entry = `${lineNumber}: ${line}`;
    const size = Buffer.byteLength(entry);
    if (formatted.length === MAX_LINES || size > remainingBytes) {
      formatted.push(TRUNCATED);
      break;
    }
    formatted.push(entry);
    remainingBytes -= size + 1;
    if (lineNumber === range.endLine) break;
  }
  return formatted.join("\n");
}

function* readLines(fd: number, startLine: number): Generator<string> {
  const buffer = Buffer.alloc(READ_CHUNK_BYTES);
  const decoder = new StringDecoder("utf8");
  let pending = "";
  let lineNumber = 1;

  for (let count = fs.readSync(fd, buffer); count > 0; count = fs.readSync(fd, buffer)) {
    const lines = decoder.write(buffer.subarray(0, count)).split("\n");
    const tail = lines.pop()!;
    for (const line of lines) {
      yield (pending + line).slice(0, MAX_BYTES + 1);
      pending = "";
      lineNumber += 1;
    }
    pending = (pending + tail).slice(0, MAX_BYTES + 1);
    if (lineNumber >= startLine && Buffer.byteLength(pending) > MAX_BYTES) {
      yield pending;
      return;
    }
  }
  yield (pending + decoder.end()).slice(0, MAX_BYTES + 1);
}
