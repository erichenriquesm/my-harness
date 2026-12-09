import { describe, expect, it } from "bun:test";
import { buildFrame, STYLE } from "../../../../../src/cli/tui/model.ts";
import type { StatusState } from "../../../../../src/cli/tui/model.ts";
import { status } from "./statusFixture.ts";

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
