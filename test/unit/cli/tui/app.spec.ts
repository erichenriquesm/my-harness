import { BRACKETED_PASTE_START, BRACKETED_PASTE_END, KEY_PAGE_UP, KEY_SHIFT_ENTER_CSI_U, CONTROL_INTERRUPT, CSI, KEY_MOUSE_WHEEL_UP, KEY_MOUSE_WHEEL_DOWN } from "../../../../src/cli/terminalSequences.ts";
import { describe, expect, it } from "bun:test";
import { PassThrough, Writable } from "node:stream";
import { TuiApp } from "../../../../src/cli/tui/app.ts";
import type { StatusState } from "../../../../src/cli/tui/model.ts";

function makeStreams(): {
  stdin: NodeJS.ReadStream;
  stdout: NodeJS.WriteStream;
  output: () => string;
} {
  const stdin = new PassThrough() as unknown as NodeJS.ReadStream;
  stdin.isRaw = false;
  stdin.setRawMode = () => stdin;

  const chunks: string[] = [];
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(String(chunk));
      callback();
    },
  }) as unknown as NodeJS.WriteStream;
  stdout.columns = 72;
  stdout.rows = 24;

  return { stdin, stdout, output: () => chunks.join("") };
}

const STATUS: StatusState = {
  model: "test-model",
  reasoning: "auto",
  permissionMode: "ask",
  lastPromptTokens: 0,
  totalTokens: 0,
  contextWindowTokens: 10_000,
};

async function tick(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 30));
}

describe("TUI app input", () => {
  it("routes wheel reports to the transcript and resets mouse reporting on exit", () => {
    const { stdin, stdout, output } = makeStreams();
    const app = new TuiApp({ stdin, stdout, useColor: false, status: STATUS });
    for (let line = 1; line <= 40; line++) app.transcript.addLine(`Transcript line ${line}.`);
    app.start();

    try {
      expect(output()).toContain(`${CSI}?1006h${CSI}?1000h`);
      expect(output()).toContain("Transcript line 40.");

      stdin.write(KEY_MOUSE_WHEEL_UP.repeat(20));
      const atTop = output().length;
      stdin.write(KEY_MOUSE_WHEEL_UP);
      expect(output().slice(atTop)).toContain("Transcript line 1.");

      const beforeDown = output().length;
      stdin.write(KEY_MOUSE_WHEEL_DOWN);
      const afterDown = output().slice(beforeDown);
      expect(afterDown).toContain("Transcript line 4.");
      expect(afterDown).not.toContain("Transcript line 1.");
    } finally {
      app.stop({ printTranscript: false });
    }

    expect(output()).toEndWith(`${CSI}?1000l${CSI}?1006l${CSI}?1049l`);
  });

  it("keeps a multi-chunk bracketed paste in the editor without submitting", async () => {
    const { stdin, stdout } = makeStreams();
    const app = new TuiApp({ stdin, stdout, useColor: false, status: STATUS });
    app.start();

    const result = app.readLine("❯ ");
    stdin.write(`${BRACKETED_PASTE_START}first\r\nsec`);
    await tick();
    stdin.write(`ond${BRACKETED_PASTE_END}`);
    await tick();

    expect(app.isReadingInput).toBe(true);
    stdin.write("\r");
    expect(await result).toBe("first\nsecond");
    app.stop({ printTranscript: false });
  });

  it("keeps a large 40-line paste intact and submits only on explicit Enter", async () => {
    const { stdin, stdout } = makeStreams();
    const app = new TuiApp({ stdin, stdout, useColor: false, status: STATUS });
    app.start();

    const expected = Array.from(
      { length: 40 },
      (_, index) => `line${index + 1} ${"x".repeat(60)}`,
    ).join("\n");
    const result = app.readLine("❯ ");
    stdin.write(`${BRACKETED_PASTE_START}${expected.replace(/\n/g, "\r\n")}${BRACKETED_PASTE_END}`);
    await tick();

    // The paste must not auto-submit; the whole body stays editable.
    expect(app.isReadingInput).toBe(true);

    stdin.write("\r");
    expect(await result).toBe(expected);
    app.stop({ printTranscript: false });
  });

  it("pans a pasted draft with PgUp instead of scrolling the transcript", async () => {
    const { stdin, stdout, output } = makeStreams();
    const app = new TuiApp({ stdin, stdout, useColor: false, status: STATUS });
    app.start();

    const expected = Array.from(
      { length: 40 },
      (_, index) => `line${index + 1} ${"x".repeat(40)}`,
    ).join("\n");
    const result = app.readLine("❯ ");
    stdin.write(`${BRACKETED_PASTE_START}${expected.replace(/\n/g, "\r\n")}${BRACKETED_PASTE_END}`);
    await tick();
    expect(app.isReadingInput).toBe(true);

    const before = output().length;
    stdin.write(KEY_PAGE_UP);
    await tick();

    const fresh = output().slice(before);
    // PgUp reveals the top of the draft; the tail (line40) is no longer drawn.
    expect(fresh).toContain("line26 ");
    expect(fresh).not.toContain("line40 ");

    stdin.write(CONTROL_INTERRUPT);
    await tick();
    stdin.write(CONTROL_INTERRUPT);
    expect(await result).toBeNull();
    app.stop({ printTranscript: false });
  });

  it("inserts a newline on Shift+Enter and submits only on Enter", async () => {
    const { stdin, stdout } = makeStreams();
    const app = new TuiApp({ stdin, stdout, useColor: false, status: STATUS });
    app.start();

    const result = app.readLine("❯ ");
    stdin.write(`line1${KEY_SHIFT_ENTER_CSI_U}line2`);
    await tick();
    expect(app.isReadingInput).toBe(true);

    stdin.write("\r");
    expect(await result).toBe("line1\nline2");
    app.stop({ printTranscript: false });
  });

  it("renders slash-command suggestions after typing /", async () => {
    const { stdin, stdout, output } = makeStreams();
    const app = new TuiApp({ stdin, stdout, useColor: false, status: STATUS });
    app.start();

    const result = app.readLine("❯ ");
    stdin.write("/");
    await tick();

    const rendered = output();
    expect(rendered).toContain("/help");
    expect(rendered).toContain("/model");

    stdin.write(CONTROL_INTERRUPT);
    await tick();
    stdin.write(CONTROL_INTERRUPT);
    expect(await result).toBeNull();
    app.stop({ printTranscript: false });
  });
});
