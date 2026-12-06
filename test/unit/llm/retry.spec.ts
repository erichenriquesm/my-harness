import { describe, expect, it } from "bun:test";
import { LlmQuotaExceededError } from "../../../src/core/errors.ts";
import { extractRetryAfterMs, withExponentialBackoff } from "../../../src/llm/retry.ts";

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
});
