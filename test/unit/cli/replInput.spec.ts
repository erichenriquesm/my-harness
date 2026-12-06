import { describe, expect, it } from "bun:test";
import { PassThrough } from "node:stream";
import { computeVisualLayout, parseKeyTokens, readTtyPromptInput } from "../../../src/cli/replInput.ts";

describe("replInput", () => {
  it("parses Enter, Shift+Enter, Alt+Enter, Ctrl+J as newline and Ctrl+S/Ctrl+D for submit/eof", () => {
    expect(parseKeyTokens("\r")).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens("\x1b[13;2u")).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens("\x1b[27;2;13~")).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens("\x1b\r")).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens("\n")).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens("\x13")).toEqual([{ type: "submit" }]);
    expect(parseKeyTokens("\x04")).toEqual([{ type: "eof" }]);
    expect(parseKeyTokens("\x1b[200~line1\r\nline2\x1b[201~")).toEqual([
      { type: "text", text: "line1\nline2" },
    ]);
    expect(parseKeyTokens("abc\x7f\x1b[D")).toEqual([
      { type: "text", text: "abc" },
      { type: "backspace" },
      { type: "left" },
    ]);
  });

  it("computes visual cursor layout across multiline and wrapped lines", () => {
    // "> hello\n  world" with cursor at end (13)
    const layout = computeVisualLayout("hello\nworld", 11, 2, 2, 80);
    expect(layout).toEqual({ cursorRow: 1, cursorCol: 7, endRow: 1 });

    // Exact terminal width boundary (2 + 78 = 80) stays on row 0 (pending wrap)
    const exactWidth = computeVisualLayout("a".repeat(78), 78, 2, 2, 80);
    expect(exactWidth).toEqual({ cursorRow: 0, cursorCol: 79, endRow: 0 });
  });

  it("reads normal typing without emitting newlines and supports Shift+Enter multiline input", async () => {
    const stdin = new PassThrough() as unknown as NodeJS.ReadStream;
    stdin.isRaw = false;
    stdin.setRawMode = () => stdin;

    const stdoutChunks: string[] = [];
    const stdout = new PassThrough() as unknown as NodeJS.WriteStream;
    stdout.columns = 80;
    stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk.toString("utf8")));

    const promise = readTtyPromptInput({
      promptPrefix: "> ",
      stdin,
      stdout,
      useColor: false,
    });

    // Normal characters must not write any '\n' during typing
    stdin.write("o");
    stdin.write("p");
    stdin.write("a");
    stdin.write("a");
    const outputWhileTyping = stdoutChunks.join("");
    expect(outputWhileTyping).not.toContain("\n");

    // Enter and Shift+Enter both insert newlines without submitting
    stdin.write("\r");
    stdin.write("linha2");
    stdin.write("\x1b[13;2u");
    stdin.write("linha3");
    stdin.write("\x04");

    const result = await promise;
    expect(result).toBe("opaa\nlinha2\nlinha3");
  });

  it("submits with Ctrl+S and exits with Ctrl+D on empty buffer", async () => {
    const stdin = new PassThrough() as unknown as NodeJS.ReadStream;
    stdin.isRaw = false;
    stdin.setRawMode = () => stdin;

    const stdout = new PassThrough() as unknown as NodeJS.WriteStream;
    stdout.columns = 80;

    const firstPrompt = readTtyPromptInput({ promptPrefix: "> ", stdin, stdout, useColor: false });
    stdin.write("oi\r2\x13");
    expect(await firstPrompt).toBe("oi\n2");

    const emptyPrompt = readTtyPromptInput({ promptPrefix: "> ", stdin, stdout, useColor: false });
    stdin.write("\x04");
    expect(await emptyPrompt).toBeNull();
  });
});
