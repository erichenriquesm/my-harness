import { afterEach, describe, expect, it } from "bun:test";
import { LlmQuotaExceededError } from "../../../../src/core/errors.ts";
import { GeminiLlmProvider } from "../../../../src/llm/gemini/geminiProvider.ts";
import { FakeIdGenerator } from "../../../fakes/index.ts";

let activeServer: ReturnType<typeof Bun.serve> | null = null;

afterEach(() => {
  if (activeServer) {
    activeServer.stop(true);
    activeServer = null;
  }
});

describe("TI-05: GeminiLlmProvider against in-process fake HTTP server", () => {
  it("retries on 503 and streams SSE response, and fails immediately on 401", async () => {
    let attempts = 0;

    activeServer = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        attempts += 1;

        if (url.pathname.includes("unauthorized-model")) {
          return new Response(
            JSON.stringify({ error: { code: 401, message: "API key not valid", status: "UNAUTHENTICATED" } }),
            { status: 401, headers: { "content-type": "application/json" } },
          );
        }

        if (url.pathname.includes("quota-model")) {
          return new Response(
            JSON.stringify({ error: { code: 429, message: "Quota exceeded", status: "RESOURCE_EXHAUSTED" } }),
            { status: 429, headers: { "content-type": "application/json" } },
          );
        }

        if (attempts < 2) {
          return new Response(
            JSON.stringify({ error: { code: 503, message: "Unavailable", status: "UNAVAILABLE" } }),
            { status: 503, headers: { "content-type": "application/json" } },
          );
        }

        const sseChunk = JSON.stringify({
          candidates: [
            {
              content: { role: "model", parts: [{ text: "Hello from fake Gemini!" }] },
              finishReason: "STOP",
            },
          ],
          usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 6, totalTokenCount: 18 },
        });

        return new Response(`data: ${sseChunk}\n\n`, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      },
    });

    const provider = new GeminiLlmProvider({
      apiKey: "test-key",
      baseUrl: `http://127.0.0.1:${activeServer.port}`,
      idGenerator: new FakeIdGenerator(),
      retryOptions: { baseMs: 1, capMs: 5, maxAttempts: 3, random: () => 0.5 },
    });

    const events = [];
    for await (const ev of provider.streamTurn({
      model: "gemini-2.5-flash",
      reasoningEffort: "off",
      messages: [{ id: "u1", role: "user", content: "Hi", createdAt: "2026-12-05T20:00:00Z" }],
      tools: [],
    })) {
      events.push(ev);
    }

    expect(attempts).toBe(2);
    expect(events[0]).toMatchObject({ type: "retry_wait", attempt: 1, maxAttempts: 3 });
    expect(events[1]).toEqual({ type: "text_delta", text: "Hello from fake Gemini!" });
    const complete = events[2];
    expect(complete?.type).toBe("turn_complete");
    if (complete?.type === "turn_complete") {
      expect(complete.usage.totalTokens).toBe(18);
    }

    // 401 should fail immediately without retrying
    attempts = 0;
    const consumeUnauthorized = async () => {
      for await (const _ of provider.streamTurn({
        model: "unauthorized-model",
        reasoningEffort: "off",
        messages: [{ id: "u1", role: "user", content: "Hi", createdAt: "2026-12-05T20:00:00Z" }],
        tools: [],
      })) {
        // noop
      }
    };
    await expect(consumeUnauthorized()).rejects.toThrow();
    expect(attempts).toBe(1);

    // 429 should retry and throw LlmQuotaExceededError
    attempts = 0;
    const consumeQuota = async () => {
      for await (const _ of provider.streamTurn({
        model: "quota-model",
        reasoningEffort: "off",
        messages: [{ id: "u1", role: "user", content: "Hi", createdAt: "2026-12-05T20:00:00Z" }],
        tools: [],
      })) {
        // noop
      }
    };
    await expect(consumeQuota()).rejects.toThrow(LlmQuotaExceededError);
    expect(attempts).toBe(3);
  });
});
