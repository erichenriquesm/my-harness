import { ESC } from "../../../src/cli/terminalSequences.ts";
import { describe, it, expect } from "bun:test";
import { highlightCodeBlock } from "../../../src/cli/syntaxHighlighter.ts";

describe("syntaxHighlighter", () => {
  it("highlights keywords, strings, and numbers when color is enabled", () => {
    const code = 'const x = "hello";\n// comment\nconst n = 42;';
    const highlighted = highlightCodeBlock(code, "ts", true);
    expect(highlighted).toContain("```ts");
    expect(highlighted).toContain("const");
    expect(highlighted).toContain('"hello"');
    expect(highlighted).toContain("42");
  });

  it("returns plain code when color is disabled", () => {
    const code = "const x = 123;";
    const highlighted = highlightCodeBlock(code, "js", false);
    expect(highlighted).toContain("```js");
    expect(highlighted).toContain("const x = 123;");
    expect(highlighted).not.toContain(`${ESC}[`);
  });
});
