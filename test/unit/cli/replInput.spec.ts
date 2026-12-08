import { describe, expect, it } from "bun:test";
import { PassThrough } from "node:stream";
import { computeVisualLayout, KeyDecoder, parseKeyTokens, readTtyPromptInput } from "../../../src/cli/replInput.ts";

describe("replInput", () => {
  it("recognizes Ctrl+C in raw and enhanced keyboard protocols", () => {
    for (const key of ["\x03", "\x1b[99;5u", "\x1b[99;5:1u", "\x1b[99:67;5u", "\x1b[27;5;99~"]) {
      expect(parseKeyTokens(key)).toEqual([{ type: "sigint" }]);
    }
    expect(parseKeyTokens("\x1b[99;5:3u")).toEqual([]);
    const decoder = new KeyDecoder();
    expect(decoder.push("\x1b[99;")).toEqual([]);
    expect(decoder.push("5u")).toEqual([{ type: "sigint" }]);
  });

  it("parses Shift+Enter, Alt+Enter, Ctrl+J as newline and Enter as submit", () => {
    expect(parseKeyTokens("\r")).toEqual([{ type: "submit" }]);
    expect(parseKeyTokens("\x1b[13u")).toEqual([{ type: "submit" }]);
    expect(parseKeyTokens("\x1b[13;1u")).toEqual([{ type: "submit" }]);
    expect(parseKeyTokens("\x1b[27;1;13~")).toEqual([{ type: "submit" }]);
    expect(parseKeyTokens("\x1b[13;2u")).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens("\x1b[27;2;13~")).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens("\x1b\r")).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens("\n")).toEqual([{ type: "newline" }]);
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

  it("keeps a multi-chunk bracketed paste as text and never submits mid-paste", () => {
    const decoder = new KeyDecoder();
    expect(decoder.push("\x1b[200~line1\r\nli")).toEqual([]);
    expect(decoder.push("ne2\r\nline3\x1b[201~")).toEqual([
      { type: "text", text: "line1\nline2\nline3" },
    ]);
    expect(decoder.push("\r")).toEqual([{ type: "submit" }]);
  });

  it("reassembles a paste end marker split across reads", () => {
    const decoder = new KeyDecoder();
    expect(decoder.push("\x1b[200~abc\x1b[20")).toEqual([]);
    expect(decoder.push("1~")).toEqual([{ type: "text", text: "abc" }]);
    expect(decoder.push("\r")).toEqual([{ type: "submit" }]);
  });

  it("treats raw multi-line pastes as text instead of Enter", () => {
    const decoder = new KeyDecoder();
    const body = `${"x".repeat(80)}\r\nsecond\r\n`;
    const tokens = decoder.push(body);
    expect(tokens).toEqual([{ type: "text", text: `${"x".repeat(80)}\nsecond\n` }]);
    expect(tokens.some((token) => token.type === "submit")).toBe(false);

    expect(new KeyDecoder().push("a\r\nb")).toEqual([{ type: "text", text: "a\nb" }]);
  });

  it("recognizes Shift+Enter variants, including split and colon-parameter encodings", () => {
    expect(parseKeyTokens("\x1b[13;2u")).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens("\x1b[13;2:1u")).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens("\x1b[13;2~")).toEqual([{ type: "newline" }]);

    const decoder = new KeyDecoder();
    expect(decoder.push("\x1b[13;")).toEqual([]);
    expect(decoder.push("2u")).toEqual([{ type: "newline" }]);
  });

  it("recognizes page keys with modifiers and mouse-wheel scrolling", () => {
    expect(parseKeyTokens("\x1b[5;1~")).toEqual([{ type: "pageUp" }]);
    expect(parseKeyTokens("\x1b[6;2~")).toEqual([{ type: "pageDown" }]);
    expect(parseKeyTokens("\x1b[<64;10;5M")).toEqual([{ type: "scrollUp" }]);
    expect(parseKeyTokens("\x1b[<65;10;5M")).toEqual([{ type: "scrollDown" }]);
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

    // Shift+Enter and backslash+Enter insert newlines; Enter submits
    stdin.write("\x1b[13;2u");
    stdin.write("linha2\\");
    stdin.write("\r");
    stdin.write("linha3");
    stdin.write("\r");

    const result = await promise;
    expect(result).toBe("opaa\nlinha2\nlinha3");
  });

  it("supports backspace across newlines and exits with Ctrl+D on empty buffer", async () => {
    const stdin = new PassThrough() as unknown as NodeJS.ReadStream;
    stdin.isRaw = false;
    stdin.setRawMode = () => stdin;

    const stdout = new PassThrough() as unknown as NodeJS.WriteStream;
    stdout.columns = 80;

    const firstPrompt = readTtyPromptInput({ promptPrefix: "> ", stdin, stdout, useColor: false });
    stdin.write("oi\n\x7f2\r");
    expect(await firstPrompt).toBe("oi2");

    const emptyPrompt = readTtyPromptInput({ promptPrefix: "> ", stdin, stdout, useColor: false });
    stdin.write("\x04");
    expect(await emptyPrompt).toBeNull();
  });

  it("supports history navigation, Tab completion, line editing shortcuts, and Ctrl+C", async () => {
    const stdin = new PassThrough() as unknown as NodeJS.ReadStream;
    stdin.isRaw = false;
    stdin.setRawMode = () => stdin;

    const stdout = new PassThrough() as unknown as NodeJS.WriteStream;
    stdout.columns = 80;

    // Tab completion on /rea -> "/reasoning "
    const tabPrompt = readTtyPromptInput({
      promptPrefix: "> ",
      stdin,
      stdout,
      history: ["first cmd", "second cmd"],
      useColor: false,
    });
    stdin.write("/rea\t\r");
    expect(await tabPrompt).toBe("/reasoning ");

    // History Up/Down + Ctrl+W + Home/End + Ctrl+U + Ctrl+C clear & exit
    const histPrompt = readTtyPromptInput({
      promptPrefix: "> ",
      stdin,
      stdout,
      history: ["first cmd", "second cmd"],
      useColor: false,
    });
    stdin.write("\x1b[A"); // second cmd
    stdin.write("\x1b[A"); // first cmd
    stdin.write("\x1b[B"); // second cmd
    stdin.write("\x17"); // Ctrl+W deletes "cmd" -> "second "
    stdin.write("ok\r");
    expect(await histPrompt).toBe("second ok");

    const ctrlCPrompt = readTtyPromptInput({ promptPrefix: "> ", stdin, stdout, useColor: false });
    stdin.write("abc\x03"); // clears non-empty buffer
    stdin.write("\x03"); // exits on empty buffer
    expect(await ctrlCPrompt).toBeNull();
  });
});
