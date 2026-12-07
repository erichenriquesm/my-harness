import { describe, expect, it } from "bun:test";
import {
  buildFrame,
  layoutInput,
  padBetween,
  paint,
  sanitizeText,
  STYLE,
  Transcript,
  truncateAnsi,
  visibleWidth,
  wrapPlain,
} from "../../../../src/cli/tui/model.ts";
import type { StatusState } from "../../../../src/cli/tui/model.ts";

function status(overrides: Partial<StatusState> = {}): StatusState {
  return {
    model: "gemini-3.5-flash",
    reasoning: "low",
    permissionMode: "ask",
    lastPromptTokens: 100,
    totalTokens: 200,
    contextWindowTokens: 1000,
    sessionId: "abcdef12-3456-7890",
    gitBranch: "main",
    ...overrides,
  };
}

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
    transcript.addSystem("safe \x1b[2Jcleared\x1b[31mred");
    transcript.appendAssistant("\x1b]0;pwned\x07hello\r\n");
    transcript.flushStream();

    const text = transcript.lines.map((line) => line.text).join("\n");
    expect(text).not.toContain("\x1b");
    expect(text).not.toContain("\x07");
    expect(text).not.toContain("\r");
    expect(text).toContain("safe clearedred");
    expect(text).toContain("hello");
  });
});

describe("TUI model: input layout", () => {
  it("places the cursor after the prompt on a single line", () => {
    const end = layoutInput("abc", 3, "❯ ", 40);
    expect(end.rows).toEqual(["❯ abc"]);
    expect(end).toMatchObject({ cursorRow: 0, cursorCol: 5 });

    const middle = layoutInput("abc", 1, "❯ ", 40);
    expect(middle).toMatchObject({ cursorRow: 0, cursorCol: 3 });
  });

  it("keeps continuation lines aligned under the prompt", () => {
    const start = layoutInput("ab\ncd", 3, "❯ ", 40);
    expect(start.rows).toEqual(["❯ ab", "  cd"]);
    expect(start).toMatchObject({ cursorRow: 1, cursorCol: 2 });

    const afterFirst = layoutInput("ab\ncd", 4, "❯ ", 40);
    expect(afterFirst).toMatchObject({ cursorRow: 1, cursorCol: 3 });
  });

  it("wraps long input and moves the cursor with it", () => {
    const layout = layoutInput("abcdefghij", 10, "❯ ", 10);
    expect(layout.rows).toEqual(["❯ abcdefgh", "ij"]);
    expect(layout).toMatchObject({ cursorRow: 1, cursorCol: 2 });
  });

  it("keeps the cursor on the drawn row when a line fills the width", () => {
    const layout = layoutInput("abcdefgh", 8, "❯ ", 10);
    expect(layout.rows).toEqual(["❯ abcdefgh"]);
    expect(layout).toMatchObject({ cursorRow: 0, cursorCol: 9 });
  });
});

describe("TUI model: sanitization", () => {
  it("removes CSI sequences and control characters but keeps newlines and tabs", () => {
    expect(sanitizeText("a\x1b[31mb\x1b[0m")).toBe("ab");
    expect(sanitizeText("line1\nline2\ttab")).toBe("line1\nline2\ttab");
    expect(sanitizeText("bell\x07 cr\r back\x08")).toBe("bell cr back");
  });
});

describe("TUI model: layout primitives", () => {
  it("wraps plain text by character width", () => {
    expect(wrapPlain("abcdef", 2)).toEqual(["ab", "cd", "ef"]);
    expect(wrapPlain("", 10)).toEqual([""]);
    expect(wrapPlain("abc", 10)).toEqual(["abc"]);
  });

  it("measures and pads ANSI-colored strings by visible width", () => {
    const colored = paint(STYLE.dim, "left", true);
    const padded = padBetween(colored, paint(STYLE.accent, "right", true), 20);
    expect(visibleWidth(padded)).toBe(20);
    expect(padded).toContain("left");
    expect(padded).toContain("right");
  });

  it("truncates ANSI strings to a visible width with an ellipsis", () => {
    const colored = paint(STYLE.dim, "abcdefghij", true);
    const truncated = truncateAnsi(colored, 5);
    expect(visibleWidth(truncated)).toBe(5);
    expect(truncated).toContain("…");
  });
});

describe("TUI model: frame composition", () => {
  it("composes header, transcript, input and footer at the requested size", () => {
    const frame = buildFrame({
      rows: 20,
      cols: 60,
      useColor: false,
      transcript: [{ text: "hello world", style: STYLE.text }],
      status: status({ busy: "Thinking...", spinner: "⠋" }),
      inputBuffer: "hola",
      inputCursor: 4,
      inputPrompt: "❯ ",
      inputActive: true,
      scrollOffset: 0,
    });

    expect(frame.lines).toHaveLength(20);
    expect(frame.lines[0]).toContain("my-harness");
    expect(frame.lines[0]).toContain("gemini-3.5-flash");
    expect(frame.lines[0]).toContain("main");
    expect(frame.lines.some((line) => line.includes("hello world"))).toBe(true);
    expect(frame.lines.some((line) => line.includes("❯ hola"))).toBe(true);
    expect(frame.lines.some((line) => line.includes("Thinking..."))).toBe(true);
    expect(frame.hideCursor).toBe(false);
    expect(frame.cursorRow).toBeGreaterThan(1);
  });

  it("hides the cursor and shows approval details while a modal is open", () => {
    const frame = buildFrame({
      rows: 20,
      cols: 60,
      useColor: false,
      transcript: [],
      status: status(),
      inputBuffer: "",
      inputCursor: 0,
      inputPrompt: "❯ ",
      inputActive: true,
      scrollOffset: 0,
      modal: {
        title: "Approval required · runCommand",
        lines: ["Reason: remote push", "Command: git push origin main"],
        hint: "[y] allow once · [a] always · [n] deny",
      },
    });

    expect(frame.hideCursor).toBe(true);
    expect(frame.lines.some((line) => line.includes("Approval required"))).toBe(true);
    expect(frame.lines.some((line) => line.includes("git push origin main"))).toBe(true);
    expect(frame.lines.some((line) => line.includes("[y] allow once"))).toBe(true);
  });

  it("renders slash-command suggestions above the input and aligns the cursor", () => {
    const frame = buildFrame({
      rows: 24,
      cols: 70,
      useColor: false,
      transcript: [],
      status: status(),
      inputBuffer: "/",
      inputCursor: 1,
      inputPrompt: "❯ ",
      inputActive: true,
      scrollOffset: 0,
      suggestions: [
        { usage: "/help", description: "Show available commands" },
        { usage: "/model [id]", description: "Switch LLM model" },
      ],
    });

    const helpRow = frame.lines.findIndex((line) => line.includes("/help"));
    const inputRow = frame.lines.findIndex((line) => line.includes("❯ /"));
    expect(helpRow).toBeGreaterThan(1);
    expect(inputRow).toBeGreaterThan(helpRow);
    expect(frame.lines.some((line) => line.includes("Switch LLM model"))).toBe(true);
    expect(frame.cursorRow).toBe(inputRow);
  });

  it("scrolls the transcript viewport away from the bottom", () => {
    const transcript = Array.from({ length: 20 }, (_, index) => ({
      text: `L${index}`,
      style: STYLE.text,
    }));

    const atBottom = buildFrame({
      rows: 12,
      cols: 40,
      useColor: false,
      transcript,
      status: status(),
      inputBuffer: "",
      inputCursor: 0,
      inputPrompt: "❯ ",
      inputActive: true,
      scrollOffset: 0,
    });
    expect(atBottom.lines).toContain("L19");
    expect(atBottom.lines).not.toContain("L0");

    const scrolled = buildFrame({
      rows: 12,
      cols: 40,
      useColor: false,
      transcript,
      status: status(),
      inputBuffer: "",
      inputCursor: 0,
      inputPrompt: "❯ ",
      inputActive: true,
      scrollOffset: 5,
    });
    expect(scrolled.lines).not.toContain("L19");
    expect(scrolled.lines).toContain("L9");
  });

  it("clamps scrolling so the oldest line stays at the top (no blank space above it)", () => {
    const transcript = Array.from({ length: 20 }, (_, index) => ({
      text: `L${index}`,
      style: STYLE.text,
    }));

    const frame = buildFrame({
      rows: 12,
      cols: 40,
      useColor: false,
      transcript,
      status: status(),
      inputBuffer: "",
      inputCursor: 0,
      inputPrompt: "❯ ",
      inputActive: true,
      scrollOffset: 999,
    });

    // rows 12 - header(2) - separators/footer(3) - input(1) = 6 viewport rows
    expect(frame.scrollOffset).toBe(14);
    const firstTranscriptRow = frame.lines[2];
    expect(firstTranscriptRow).toBe("L0");
    expect(frame.lines[3]).toBe("L1");
    expect(frame.lines.slice(2, 8)).toEqual(["L0", "L1", "L2", "L3", "L4", "L5"]);
  });

  it("pans a draft taller than the input window and hides the cursor when it leaves", () => {
    const buffer = Array.from(
      { length: 40 },
      (_, index) => `line${index + 1} ${"x".repeat(40)}`,
    ).join("\n");
    const base = {
      rows: 24,
      cols: 80,
      useColor: false,
      transcript: [],
      status: status(),
      inputBuffer: buffer,
      inputCursor: buffer.length,
      inputPrompt: "❯ ",
      inputActive: true,
      scrollOffset: 0,
    };

    const bottom = buildFrame(base);
    expect(bottom.inputRows).toBe(40);
    expect(bottom.inputHeight).toBe(8);
    expect(bottom.inputMaxScroll).toBe(32);
    expect(bottom.inputScroll).toBe(0);
    expect(bottom.hideCursor).toBe(false);
    // Input rows start after header(2) + viewport(11) + separator(1).
    expect(bottom.lines[14]).toContain("line33 ");
    expect(bottom.lines[21]).toContain("line40 ");

    const panned = buildFrame({ ...base, inputScroll: 999 });
    expect(panned.inputScroll).toBe(32);
    expect(panned.hideCursor).toBe(true);
    expect(panned.lines[14]).toContain("line1 ");
    expect(panned.lines[15]).toContain("line2 ");
    expect(panned.lines[21]).toContain("line8 ");
  });
});
