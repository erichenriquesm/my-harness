import { CONTROL_DELETE, CONTROL_INTERRUPT } from "../../../../src/cli/terminalSequences.ts";
import { KEY_LEFT_ARROW, KEY_SHIFT_ENTER_CSI_U, KEY_UP_ARROW, KEY_DOWN_ARROW, KEY_PAGE_UP, KEY_PAGE_DOWN } from "../../../../src/cli/terminalSequences.ts";
import { describe, expect, it } from "bun:test";
import { InputEditor } from "../../../../src/cli/tui/input.ts";
import { parseKeyTokens } from "../../../../src/cli/replInput.ts";

function feed(editor: InputEditor, chunk: string): "submit" | "cancel" | "none" {
  let result: "submit" | "cancel" | "none" = "none";
  for (const token of parseKeyTokens(chunk)) {
    result = editor.handle(token);
    if (result !== "none") return result;
  }
  return result;
}

describe("TUI input editor", () => {
  it("types text, edits with arrows/backspace and submits", () => {
    const editor = new InputEditor();
    feed(editor, "abc");
    expect(editor.buffer).toBe("abc");

    feed(editor, CONTROL_DELETE);
    expect(editor.buffer).toBe("ab");

    feed(editor, KEY_LEFT_ARROW);
    feed(editor, "X");
    expect(editor.buffer).toBe("aXb");
    expect(editor.cursor).toBe(2);

    expect(feed(editor, "\r")).toBe("submit");
  });

  it("supports Shift+Enter and a trailing backslash as newline", () => {
    const editor = new InputEditor();
    feed(editor, "line1");
    feed(editor, KEY_SHIFT_ENTER_CSI_U);
    feed(editor, "line2\\");
    feed(editor, "\r");
    feed(editor, "line3");
    expect(editor.buffer).toBe("line1\nline2\nline3");
    expect(feed(editor, "\r")).toBe("submit");
  });

  it("navigates history and completes slash commands with Tab", () => {
    const editor = new InputEditor(["first", "second"]);
    feed(editor, KEY_UP_ARROW);
    expect(editor.buffer).toBe("second");
    feed(editor, KEY_UP_ARROW);
    expect(editor.buffer).toBe("first");
    feed(editor, KEY_DOWN_ARROW);
    expect(editor.buffer).toBe("second");

    const completion = new InputEditor();
    feed(completion, "/rea");
    feed(completion, "\t");
    expect(completion.buffer).toBe("/reasoning ");
  });

  it("clears with Ctrl+C once and cancels on an already empty buffer", () => {
    const editor = new InputEditor();
    feed(editor, "abc");
    expect(feed(editor, CONTROL_INTERRUPT)).toBe("none");
    expect(editor.buffer).toBe("");
    expect(feed(editor, CONTROL_INTERRUPT)).toBe("cancel");
  });

  it("parses page up/down and leaves scrolling to the caller", () => {
    expect(parseKeyTokens(KEY_PAGE_UP)).toEqual([{ type: "pageUp" }]);
    expect(parseKeyTokens(KEY_PAGE_DOWN)).toEqual([{ type: "pageDown" }]);

    const editor = new InputEditor();
    feed(editor, "abc");
    expect(feed(editor, KEY_PAGE_UP)).toBe("none");
    expect(editor.buffer).toBe("abc");
  });
});
