import { CLEAR_SCREEN, SGR_RED_SEQUENCE, OSC_TITLE_BELL, ESC, CONTROL_BELL } from "../../../../../src/cli/terminalSequences.ts";
import { describe, expect, it } from "bun:test";
import { STYLE, Transcript } from "../../../../../src/cli/tui/model.ts";

describe("TUI model: transcript", () => {
  it("streams assistant text into complete lines and keeps a partial line", () => {
    const transcript = new Transcript();
    transcript.appendAssistant("Hello");
    expect(transcript.getPartial()).toEqual({ text: "◆ Hello", style: STYLE.assistant });

    transcript.appendAssistant(" world\nSecond");
    expect(transcript.lines).toEqual([{ text: "◆ Hello world", style: STYLE.assistant }]);
    expect(transcript.getPartial()).toEqual({ text: "Second", style: STYLE.assistant });

    transcript.flushStream();
    expect(transcript.getPartial()).toBeNull();
    expect(transcript.lines.at(-1)).toEqual({ text: "Second", style: STYLE.assistant });
  });

  it("styles fenced code blocks while streaming", () => {
    const transcript = new Transcript();
    transcript.appendAssistant("```ts\nconst x = 1;\n```\nDone\n");

    const lines = transcript.lines;
    expect(lines.some((line) => line.text.includes("```ts") && line.style === STYLE.dim)).toBe(true);
    expect(lines.some((line) => line.text === "const x = 1;" && line.style === STYLE.code)).toBe(true);
    expect(lines.some((line) => line.text === "Done" && line.style === STYLE.assistant)).toBe(true);
  });

  it("renders tool results and diffs with semantic styles", () => {
    const transcript = new Transcript();
    transcript.addToolStart("editFile", { path: "src/a.ts", target: "a", replacement: "b" });
    transcript.addToolResult({
      toolCallId: "1",
      toolName: "editFile",
      ok: true,
      output: "ok",
      diff: "@@ -1 +1 @@\n-old\n+new",
    });

    const lines = transcript.lines;
    expect(lines[0]?.style).toBe(STYLE.tool);
    expect(lines.some((line) => line.text.includes("editFile") && line.style === STYLE.ok)).toBe(true);
    expect(lines.some((line) => line.text.includes("-old") && line.style === STYLE.del)).toBe(true);
    expect(lines.some((line) => line.text.includes("+new") && line.style === STYLE.add)).toBe(true);
    expect(lines.some((line) => line.text.includes("@@") && line.style === STYLE.hunk)).toBe(true);
  });

  it("buffers slash-command output until a newline arrives", () => {
    const transcript = new Transcript();
    transcript.addSinkChunk("first\nsec");
    expect(transcript.lines).toEqual([{ text: "first", style: STYLE.system }]);
    transcript.addSinkChunk("ond\n");
    expect(transcript.lines).toEqual([
      { text: "first", style: STYLE.system },
      { text: "second", style: STYLE.system },
    ]);
  });

  it("strips terminal escape sequences from untrusted output", () => {
    const transcript = new Transcript();
    transcript.addSystem(`safe ${CLEAR_SCREEN}cleared${SGR_RED_SEQUENCE}red`);
    transcript.appendAssistant(`${OSC_TITLE_BELL}hello\r\n`);
    transcript.flushStream();

    const text = transcript.lines.map((line) => line.text).join("\n");
    expect(text).not.toContain(ESC);
    expect(text).not.toContain(CONTROL_BELL);
    expect(text).not.toContain("\r");
    expect(text).toContain("safe clearedred");
    expect(text).toContain("hello");
  });
});
