import { describe, expect, it } from "bun:test";
import { ScopedToolRegistry } from "../../../src/tools/scopedToolRegistry.ts";
import { FakeToolExecutor, FakeToolRegistry } from "../../fakes/index.ts";

describe("TU-12: ScopedToolRegistry", () => {
  const makeBase = () =>
    new FakeToolRegistry([
      new FakeToolExecutor("readFile", async () => ({ toolCallId: "", toolName: "readFile", ok: true, output: "ok" })),
      new FakeToolExecutor("writeFile", async () => ({ toolCallId: "", toolName: "writeFile", ok: true, output: "ok" })),
      new FakeToolExecutor("defineAgent", async () => ({ toolCallId: "", toolName: "defineAgent", ok: true, output: "ok" })),
      new FakeToolExecutor("invokeAgent", async () => ({ toolCallId: "", toolName: "invokeAgent", ok: true, output: "ok" })),
      new FakeToolExecutor("orchestrateAgents", async () => ({ toolCallId: "", toolName: "orchestrateAgents", ok: true, output: "ok" })),
    ]);

  it("filters definitions and lookups by allowedTools", () => {
    const scoped = new ScopedToolRegistry(makeBase(), {
      allowedTools: ["readFile"],
      depth: 1,
      maxDepth: 1,
    });

    expect(scoped.getDefinitions().map((d) => d.name)).toEqual(["readFile"]);
    expect(scoped.get("readFile")).toBeDefined();
    expect(scoped.get("writeFile")).toBeUndefined();
  });

  it("removes orchestration tools when depth >= maxDepth even without allowedTools restriction", () => {
    const scoped = new ScopedToolRegistry(makeBase(), {
      depth: 1,
      maxDepth: 1,
    });

    const names = scoped.getDefinitions().map((d) => d.name);
    expect(names).toEqual(["readFile", "writeFile"]);
    expect(scoped.get("defineAgent")).toBeUndefined();
    expect(scoped.get("invokeAgent")).toBeUndefined();
    expect(scoped.get("orchestrateAgents")).toBeUndefined();
  });
});
