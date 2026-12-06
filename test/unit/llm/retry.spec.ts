import { describe, expect, it } from "bun:test";
import { LlmQuotaExceededError } from "../../../src/core/errors.ts";
import { extractRetryAfterMs, withExponentialBackoff, withRetryStream } from "../../../src/llm/retry.ts";

describe("retry withExponentialBackoff", () => {
  it("extracts retry delay from Gemini rate-limit error messages", () => {
    const err = new LlmQuotaExceededError(
      "You exceeded your current quota. Please retry in 44.629010828s.",
    );
    expect(extractRetryAfterMs(err)).toBe(44_630);
    expect(extractRetryAfterMs(new Error("Please retry in 500ms"))).toBe(500);
    expect(extractRetryAfterMs(new Error("Unknown error"))).toBeUndefined();
  });

  it("retries LlmQuotaExceededError respecting retry delay hint", async () => {
    let attempts = 0;
    const result = await withExponentialBackoff(
      async () => {
        attempts += 1;
        if (attempts < 2) {
          throw new LlmQuotaExceededError("Rate limit exceeded. Please retry in 5ms.");
        }
        return "ok";
      },
      (err) => err as Error,
      { baseMs: 1, capMs: 5, maxAttempts: 3, maxRetryDelayMs: 50 },
    );

    expect(result).toBe("ok");
    expect(attempts).toBe(2);
  });

  it("yields retry_wait events in withRetryStream before sleeping", async () => {
    let attempts = 0;
    const events: unknown[] = [];
    const gen = withRetryStream(
      async () => {
        attempts += 1;
        if (attempts < 2) {
          throw new LlmQuotaExceededError("Rate limit exceeded. Please retry in 5ms.");
        }
        return "done";
      },
      (err) => err as Error,
      { baseMs: 1, capMs: 5, maxAttempts: 3, maxRetryDelayMs: 50 },
    );

    let finalValue = "";
    while (true) {
      const step = await gen.next();
      if (step.done) {
        finalValue = step.value;
        break;
      }
      events.push(step.value);
    }

    expect(finalValue).toBe("done");
    expect(events).toEqual([
      {
        type: "retry_wait",
        attempt: 1,
        maxAttempts: 3,
        delayMs: 50,
        reason: "Rate limit exceeded. Please retry in 5ms.",
      },
    ]);
  });
});
