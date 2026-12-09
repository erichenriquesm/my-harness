import { CONTROL_BELL, CONTROL_BACKSPACE } from "../../../../../src/cli/terminalSequences.ts";
import { SGR_RED_SEQUENCE, ANSI_RESET } from "../../../../../src/cli/terminalSequences.ts";
import { describe, expect, it } from "bun:test";
import { padBetween, paint, sanitizeText, STYLE, truncateAnsi, visibleWidth, wrapPlain } from "../../../../../src/cli/tui/model.ts";

describe("TUI model: sanitization", () => {
  it("removes CSI sequences and control characters but keeps newlines and tabs", () => {
    expect(sanitizeText(`a${SGR_RED_SEQUENCE}b${ANSI_RESET}`)).toBe("ab");
    expect(sanitizeText("line1\nline2\ttab")).toBe("line1\nline2\ttab");
    expect(sanitizeText(`bell${CONTROL_BELL} cr\r back${CONTROL_BACKSPACE}`)).toBe("bell cr back");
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
