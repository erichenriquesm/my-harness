import { describe, expect, it } from "bun:test";
import { parseExportArguments } from "../../../src/cli/slashCommands/parseExportArguments.ts";

describe("parseExportArguments", () => {
  it("TU-04 accepts paths with spaces and a session-like filename", () => {
    expect(parseExportArguments("notes/report--session.md")).toEqual({
      ok: true, value: { path: "notes/report--session.md" },
    });
    expect(parseExportArguments("notes/my report.md --session ses_123")).toEqual({
      ok: true, value: { path: "notes/my report.md", sessionId: "ses_123" },
    });
  });

  it("accepts the documented session_id alias", () => {
    expect(parseExportArguments("report.md --session_id ses_123")).toEqual({
      ok: true, value: { path: "report.md", sessionId: "ses_123" },
    });
  });

  it("explains missing paths, invalid extensions and malformed options", () => {
    expect(parseExportArguments("")).toMatchObject({ ok: false, message: "Missing required output path." });
    expect(parseExportArguments("report.txt")).toMatchObject({ ok: false, message: expect.stringContaining("must end in .md") });
    expect(parseExportArguments("report.md --session")).toMatchObject({ ok: false, message: expect.stringContaining("incomplete option") });
    expect(parseExportArguments("report.md --session ses_1 --session ses_2")).toMatchObject({ ok: false });
    expect(parseExportArguments("report.md --bad-option x")).toMatchObject({ ok: false, message: expect.stringContaining("--bad-option") });
  });
});
