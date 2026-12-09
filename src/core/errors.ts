import { HARNESS_ERROR_CODE } from "./types/errors.ts";
import type { HarnessErrorCode } from "./types/errors.ts";

export { HARNESS_ERROR_CODE } from "./types/errors.ts";
export type { HarnessErrorCode } from "./types/errors.ts";

export class HarnessError extends Error {
  readonly code: HarnessErrorCode;

  constructor(code: HarnessErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
    this.code = code;
  }
}

export class MissingConfigError extends HarnessError {
  constructor(
    code: typeof HARNESS_ERROR_CODE.MISSING_API_KEY | typeof HARNESS_ERROR_CODE.MISSING_MODEL_CONFIG | typeof HARNESS_ERROR_CODE.UNSUPPORTED_PROVIDER,
    message: string,
  ) {
    super(code, message);
  }
}

export class WorkspaceBoundaryError extends HarnessError {
  constructor(targetPath: string, repoRoot: string) {
    super(HARNESS_ERROR_CODE.WORKSPACE_BOUNDARY, `Path "${targetPath}" escapes workspace root "${repoRoot}".`);
  }
}

export class PermissionDeniedError extends HarnessError {
  constructor(reason: string) {
    super(HARNESS_ERROR_CODE.PERMISSION_DENIED, reason);
  }
}

export class MaxIterationsReachedError extends HarnessError {
  constructor(maxIterations: number) {
    super(HARNESS_ERROR_CODE.MAX_ITERATIONS_REACHED, `Agent loop reached maximum of ${maxIterations} iterations.`);
  }
}

export class MaxDepthReachedError extends HarnessError {
  constructor(maxDepth: number) {
    super(HARNESS_ERROR_CODE.MAX_DEPTH_REACHED, `Subagent delegation depth limit (${maxDepth}) reached.`);
  }
}

export class LlmTransientError extends HarnessError {
  readonly statusCode?: number;

  constructor(message: string, statusCode?: number, options?: ErrorOptions) {
    super(HARNESS_ERROR_CODE.LLM_TRANSIENT_FAILURE, message, options);
    this.statusCode = statusCode;
  }
}

export class LlmQuotaExceededError extends HarnessError {
  constructor(message = "Gemini API quota exceeded (429 RESOURCE_EXHAUSTED).") {
    super(HARNESS_ERROR_CODE.LLM_QUOTA_EXCEEDED, message);
  }
}

export class ContextLengthExceededError extends HarnessError {
  constructor(message = "Prompt exceeds the model context window even after compaction.") {
    super(HARNESS_ERROR_CODE.CONTEXT_LENGTH_EXCEEDED, message);
  }
}
