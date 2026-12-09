import { describe, expect, it } from "bun:test";
import { layoutInput } from "../../../../../src/cli/tui/model.ts";

describe("TUI model: input layout", () => {
  it("places the cursor after the prompt on a single line", () => {
    const end = layoutInput({ buffer: "abc", cursor: 3, prompt: "❯ ", columns: 40 });
    expect(end.rows).toEqual(["❯ abc"]);
    expect(end).toMatchObject({ cursorRow: 0, cursorCol: 5 });

    const middle = layoutInput({ buffer: "abc", cursor: 1, prompt: "❯ ", columns: 40 });
    expect(middle).toMatchObject({ cursorRow: 0, cursorCol: 3 });
  });

  it("keeps continuation lines aligned under the prompt", () => {
    const start = layoutInput({ buffer: "ab\ncd", cursor: 3, prompt: "❯ ", columns: 40 });
    expect(start.rows).toEqual(["❯ ab", "  cd"]);
    expect(start).toMatchObject({ cursorRow: 1, cursorCol: 2 });

    const afterFirst = layoutInput({ buffer: "ab\ncd", cursor: 4, prompt: "❯ ", columns: 40 });
    expect(afterFirst).toMatchObject({ cursorRow: 1, cursorCol: 3 });
  });

  it("wraps long input and moves the cursor with it", () => {
    const layout = layoutInput({ buffer: "abcdefghij", cursor: 10, prompt: "❯ ", columns: 10 });
    expect(layout.rows).toEqual(["❯ abcdefgh", "ij"]);
    expect(layout).toMatchObject({ cursorRow: 1, cursorCol: 2 });
  });

  it("keeps the cursor on the drawn row when a line fills the width", () => {
    const layout = layoutInput({ buffer: "abcdefgh", cursor: 8, prompt: "❯ ", columns: 10 });
    expect(layout.rows).toEqual(["❯ abcdefgh"]);
    expect(layout).toMatchObject({ cursorRow: 0, cursorCol: 9 });
  });
});
