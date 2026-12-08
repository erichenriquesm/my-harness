import { afterEach, describe, expect, it } from "bun:test";
import { LlmQuotaExceededError } from "../../../src/core/errors.ts";
import { AnthropicLlmProvider } from "../../../src/llm/anthropic/anthropicProvider.ts";
import { OpenAILlmProvider } from "../../../src/llm/openai/openaiProvider.ts";
import { FakeIdGenerator } from "../../fakes/index.ts";

let server: ReturnType<typeof Bun.serve> | null = null;

afterEach(() => {
  if (server) {
    server.stop(true);
    server = null;
  }
});

describe("AnthropicLlmProvider & OpenAILlmProvider integration", () => {
  it("AnthropicLlmProvider streams thinking, text, and tool_use via SSE", async () => {
    server = Bun.serve({
      port: 0,
      fetch(req) {
        expect(req.headers.get("x-api-key")).toBe("sk-ant-test");
        const sse = [
          `event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { usage: { input_tokens: 25 } } })}\n\n`,
          `event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } })}\n\n`,
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Step 1" } })}\n\n`,
          `event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 0 })}\n\n`,
          `event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_1", name: "readFile" } })}\n\n`,
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"path":"README.md"}' } })}\n\n`,
          `event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 1 })}\n\n`,
          `event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 2, content_block: { type: "text", text: "" } })}\n\n`,
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 2, delta: { type: "text_delta", text: "Checking the file" } })}\n\n`,
          `event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 2 })}\n\n`,
          `event: message_delta\ndata: ${JSON.stringify({ type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 12 } })}\n\n`,
        ].join("");

        return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
      },
    });

    const provider = new AnthropicLlmProvider({
      apiKey: "sk-ant-test",
      baseUrl: `http://127.0.0.1:${server.port}`,
      idGenerator: new FakeIdGenerator(),
    });

    const events = [];
    for await (const ev of provider.streamTurn({
      model: "claude-sonnet-4-20250514",
      reasoningEffort: "low",
      messages: [{ id: "u1", role: "user", content: "Read README", createdAt: "2026-12-05T21:00:00Z" }],
      tools: [{ name: "readFile", description: "Read", parametersJsonSchema: { type: "object" } }],
    })) {
      events.push(ev);
    }

    expect(events[0]).toEqual({ type: "thought_delta", text: "Step 1" });
    expect(events[1]).toEqual({ type: "text_delta", text: "Checking the file" });
    const complete = events[2];
    expect(complete?.type).toBe("turn_complete");
    if (complete?.type === "turn_complete") {
      expect(complete.finishReason).toBe("TOOL_CALLS");
      expect(complete.toolCalls[0]).toEqual({ id: "toolu_1", name: "readFile", args: { path: "README.md" } });
      expect(complete.usage.totalTokens).toBe(37);
    }
  });

  it.each([
    { model: "gpt-4.1", effort: "medium", expected: undefined },
    { model: "gpt-5.6-sol", effort: "auto", expected: "none" },
    { model: "gpt-5.6-sol", effort: "off", expected: "none" },
    { model: "gpt-6-luna", effort: "high", expected: "none" },
  ] as const)("OpenAILlmProvider streams text, tool_calls, and usage for %s", async ({ model, effort, expected }) => {
    server = Bun.serve({
      port: 0,
      async fetch(req) {
        expect(req.headers.get("authorization")).toBe("Bearer sk-openai-test");
        const body = await req.json() as Record<string, unknown>;
        expect(body).toMatchObject({
          model,
          tools: [{ type: "function", function: { name: "readFile" } }],
        });
        expect(body.reasoning_effort).toBe(expected);
        const sse = [
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Checking " }, finish_reason: null }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "readFile", arguments: '{"path":' } }] }, finish_reason: null }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"a.ts"}' } }] }, finish_reason: "tool_calls" }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 30, completion_tokens: 15, total_tokens: 45 } })}\n\n`,
          `data: [DONE]\n\n`,
        ].join("");

        return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
      },
    });

    const provider = new OpenAILlmProvider({
      apiKey: "sk-openai-test",
      baseUrl: `http://127.0.0.1:${server.port}`,
      idGenerator: new FakeIdGenerator(),
    });

    const events = [];
    for await (const ev of provider.streamTurn({
      model,
      reasoningEffort: effort,
      messages: [{ id: "u1", role: "user", content: "Check a.ts", createdAt: "2026-12-05T21:00:00Z" }],
      tools: [{ name: "readFile", description: "Read", parametersJsonSchema: { type: "object" } }],
    })) {
      events.push(ev);
    }

    expect(events[0]).toEqual({ type: "text_delta", text: "Checking " });
    const complete = events[1];
    expect(complete?.type).toBe("turn_complete");
    if (complete?.type === "turn_complete") {
      expect(complete.finishReason).toBe("TOOL_CALLS");
      expect(complete.toolCalls[0]).toEqual({ id: "call_1", name: "readFile", args: { path: "a.ts" } });
      expect(complete.usage.totalTokens).toBe(45);
    }
  });
});

const retryProviders = [
  {
    name: "Anthropic",
    Provider: AnthropicLlmProvider,
    model: "claude-sonnet-4-20250514",
    response: { type: "message_delta", delta: { stop_reason: "end_turn" } },
  },
  {
    name: "OpenAI",
    Provider: OpenAILlmProvider,
    model: "gpt-4.1",
    response: { choices: [{ delta: {}, finish_reason: "stop" }] },
  },
];

for (const { name, Provider, model, response } of retryProviders) {
  describe(`${name} retry and HTTP errors`, () => {
    function startProvider(fetch: (req: Request) => Response, timeoutMs?: number) {
      server = Bun.serve({ port: 0, fetch });
      return new Provider({
        apiKey: "test-key",
        baseUrl: `http://127.0.0.1:${server.port}`,
        idGenerator: new FakeIdGenerator(),
        timeoutMs,
        retryOptions: { baseMs: 1, capMs: 5, maxAttempts: 3, random: () => 0.5 },
      });
    }

    const input = { model, reasoningEffort: "off", messages: [], tools: [] } as const;

    it("times out an open response body without replaying the stream", async () => {
      let attempts = 0;
      const provider = startProvider(() => {
        attempts += 1;
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(": connected\n\n"));
          },
        });
        return new Response(body, { headers: { "content-type": "text/event-stream" } });
      }, 100);

      await expect(Array.fromAsync(provider.streamTurn(input))).rejects.toThrow(`${name} request timed out`);
      expect(attempts).toBe(1);
    });

    it("retries a 503 and completes the SSE stream", async () => {
      let attempts = 0;
      const provider = startProvider(() => {
        attempts += 1;
        if (attempts === 1) return new Response("Unavailable", { status: 503 });
        return new Response(`data: ${JSON.stringify(response)}\n\n`, {
          headers: { "content-type": "text/event-stream" },
        });
      });

      const events = await Array.fromAsync(provider.streamTurn(input));
      expect(attempts).toBe(2);
      expect(events).toMatchObject([
        { type: "retry_wait", attempt: 1, maxAttempts: 3 },
        { type: "turn_complete", finishReason: "STOP" },
      ]);
    });

    it("reports a quota error after exhausting retries on 429", async () => {
      let attempts = 0;
      const provider = startProvider(() => {
        attempts += 1;
        return new Response("Quota exceeded", { status: 429 });
      });

      await expect(Array.fromAsync(provider.streamTurn(input))).rejects.toThrow(LlmQuotaExceededError);
      expect(attempts).toBe(3);
    });

    it.each([401, 402, 403])("fails without retry on HTTP %i", async (status) => {
      let attempts = 0;
      const provider = startProvider(() => {
        attempts += 1;
        return new Response("Request rejected", { status });
      });

      await expect(Array.fromAsync(provider.streamTurn(input))).rejects.toMatchObject({ status });
      expect(attempts).toBe(1);
    });
  });
}
