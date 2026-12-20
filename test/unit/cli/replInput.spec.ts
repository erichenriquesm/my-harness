import { INPUT_CTRL_C, KEY_CTRL_C_CSI_U, KEY_CTRL_C_CSI_U_MODIFIED, KEY_CTRL_C_CSI_U_ALT_ENCODING, KEY_CTRL_C_XTERM, KEY_CTRL_C_CSI_U_RELEASE, KEY_ENTER_CSI_U, KEY_ENTER_CSI_U_EXPLICIT, KEY_ENTER_XTERM, KEY_SHIFT_ENTER_CSI_U, KEY_SHIFT_ENTER_XTERM, KEY_SHIFT_ENTER_CSI_U_EVENT, KEY_SHIFT_ENTER_TILDE, KEY_PAGE_UP, KEY_PAGE_DOWN, KEY_MOUSE_WHEEL_UP, KEY_MOUSE_WHEEL_DOWN, KEY_LEFT_ARROW, KEY_UP_ARROW, KEY_DOWN_ARROW, BRACKETED_PASTE_START, BRACKETED_PASTE_END, CSI, INPUT_ESCAPE, CONTROL_EOF, CONTROL_DELETE, CONTROL_DELETE_WORD, CONTROL_INTERRUPT } from "../../../src/cli/terminalSequences.ts";
import { describe, expect, it } from "bun:test";
import { PassThrough } from "node:stream";
import { computeVisualLayout, KeyDecoder, parseKeyTokens, readTtyPromptInput } from "../../../src/cli/replInput.ts";

describe("replInput", () => {
  it("recognizes Ctrl+C in raw and enhanced keyboard protocols", () => {
    for (const key of [INPUT_CTRL_C, KEY_CTRL_C_CSI_U, KEY_CTRL_C_CSI_U_MODIFIED, KEY_CTRL_C_CSI_U_ALT_ENCODING, KEY_CTRL_C_XTERM]) {
      expect(parseKeyTokens(key)).toEqual([{ type: "sigint" }]);
    }
    expect(parseKeyTokens(KEY_CTRL_C_CSI_U_RELEASE)).toEqual([]);
    const decoder = new KeyDecoder();
    expect(decoder.push(`${CSI}99;`)).toEqual([]);
    expect(decoder.push("5u")).toEqual([{ type: "sigint" }]);
  });

  it("parses Shift+Enter, Alt+Enter, Ctrl+J as newline and Enter as submit", () => {
    expect(parseKeyTokens("\r")).toEqual([{ type: "submit" }]);
    expect(parseKeyTokens(KEY_ENTER_CSI_U)).toEqual([{ type: "submit" }]);
    expect(parseKeyTokens(KEY_ENTER_CSI_U_EXPLICIT)).toEqual([{ type: "submit" }]);
    expect(parseKeyTokens(KEY_ENTER_XTERM)).toEqual([{ type: "submit" }]);
    expect(parseKeyTokens(KEY_SHIFT_ENTER_CSI_U)).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens(KEY_SHIFT_ENTER_XTERM)).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens(`${INPUT_ESCAPE}\r`)).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens("\n")).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens(CONTROL_EOF)).toEqual([{ type: "eof" }]);
    expect(parseKeyTokens(`${BRACKETED_PASTE_START}line1\r\nline2${BRACKETED_PASTE_END}`)).toEqual([
      { type: "text", text: "line1\nline2" },
    ]);
    expect(parseKeyTokens(`abc${CONTROL_DELETE}${KEY_LEFT_ARROW}`)).toEqual([
      { type: "text", text: "abc" },
      { type: "backspace" },
      { type: "left" },
    ]);
  });

  it("keeps a multi-chunk bracketed paste as text and never submits mid-paste", () => {
    const decoder = new KeyDecoder();
    expect(decoder.push(`${BRACKETED_PASTE_START}line1\r\nli`)).toEqual([]);
    expect(decoder.push(`ne2\r\nline3${BRACKETED_PASTE_END}`)).toEqual([
      { type: "text", text: "line1\nline2\nline3" },
    ]);
    expect(decoder.push("\r")).toEqual([{ type: "submit" }]);
  });

  it("reassembles a paste end marker split across reads", () => {
    const decoder = new KeyDecoder();
    expect(decoder.push(`${BRACKETED_PASTE_START}abc${CSI}20`)).toEqual([]);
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
    expect(parseKeyTokens(KEY_SHIFT_ENTER_CSI_U)).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens(KEY_SHIFT_ENTER_CSI_U_EVENT)).toEqual([{ type: "newline" }]);
    expect(parseKeyTokens(KEY_SHIFT_ENTER_TILDE)).toEqual([{ type: "newline" }]);

    const decoder = new KeyDecoder();
    expect(decoder.push(`${CSI}13;`)).toEqual([]);
    expect(decoder.push("2u")).toEqual([{ type: "newline" }]);
  });

  it("recognizes page keys with modifiers and mouse-wheel scrolling", () => {
    expect(parseKeyTokens(`${CSI}5;1~`)).toEqual([{ type: "pageUp" }]);
    expect(parseKeyTokens(`${CSI}6;2~`)).toEqual([{ type: "pageDown" }]);
    expect(parseKeyTokens(KEY_MOUSE_WHEEL_UP)).toEqual([{ type: "scrollUp" }]);
    expect(parseKeyTokens(KEY_MOUSE_WHEEL_DOWN)).toEqual([{ type: "scrollDown" }]);
  });

  it("handles a burst of mouse reports and Enter from the same terminal read", () => {
    const decoder = new KeyDecoder();
    const wheelSteps = 8;

    const tokens = decoder.push(`${CSI}<0;10;5M${KEY_MOUSE_WHEEL_UP.repeat(wheelSteps)}\r`);

    expect(tokens).toEqual([
      ...Array.from({ length: wheelSteps }, () => ({ type: "scrollUp" as const })),
      { type: "submit" },
    ]);
  });

  it("keeps unbracketed multiline paste as text when a wheel report shares the read", () => {
    const decoder = new KeyDecoder();
    const firstLine = "pasted text ".repeat(6);

    expect(decoder.push(`${firstLine}${KEY_MOUSE_WHEEL_UP}\rsecond line`)).toEqual([
      { type: "text", text: `${firstLine}\nsecond line` },
    ]);
  });

  it("computes visual cursor layout across multiline and wrapped lines", () => {
    // "> hello\n  world" with cursor at end (13)
    const layout = computeVisualLayout({
      buffer: "hello\nworld",
      cursor: 11,
      promptWidth: 2,
      continuationWidth: 2,
      columns: 80,
    });
    expect(layout).toEqual({ cursorRow: 1, cursorCol: 7, endRow: 1 });

    // Exact terminal width boundary (2 + 78 = 80) stays on row 0 (pending wrap)
    const exactWidth = computeVisualLayout({
      buffer: "a".repeat(78),
      cursor: 78,
      promptWidth: 2,
      continuationWidth: 2,
      columns: 80,
    });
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
    stdin.write(KEY_SHIFT_ENTER_CSI_U);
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
    stdin.write(`oi\n${CONTROL_DELETE}2\r`);
    expect(await firstPrompt).toBe("oi2");

    const emptyPrompt = readTtyPromptInput({ promptPrefix: "> ", stdin, stdout, useColor: false });
    stdin.write(CONTROL_EOF);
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
    stdin.write(KEY_UP_ARROW); // second cmd
    stdin.write(KEY_UP_ARROW); // first cmd
    stdin.write(KEY_DOWN_ARROW); // second cmd
    stdin.write(CONTROL_DELETE_WORD); // Ctrl+W deletes "cmd" -> "second "
    stdin.write("ok\r");
    expect(await histPrompt).toBe("second ok");

    const ctrlCPrompt = readTtyPromptInput({ promptPrefix: "> ", stdin, stdout, useColor: false });
    stdin.write(`abc${CONTROL_INTERRUPT}`); // clears non-empty buffer
    stdin.write(INPUT_CTRL_C); // exits on empty buffer
    expect(await ctrlCPrompt).toBeNull();
  });
});
