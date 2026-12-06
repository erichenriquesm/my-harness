export type HarnessErrorCode =
  | "MISSING_API_KEY"
  | "MISSING_MODEL_CONFIG"
  | "UNSUPPORTED_PROVIDER"
  | "WORKSPACE_BOUNDARY"
  | "PERMISSION_DENIED"
  | "LLM_TRANSIENT_FAILURE"
  | "LLM_QUOTA_EXCEEDED"
  | "CONTEXT_LENGTH_EXCEEDED"
  | "MAX_ITERATIONS_REACHED"
  | "MAX_DEPTH_REACHED"
  | "INVALID_TOOL_ARGS"
  | "SESSION_NOT_FOUND"
  | "SUBAGENT_NOT_FOUND";

export class HarnessError extends Error {
  readonly code: HarnessErrorCode;

  constructor(code: HarnessErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
    this.code = code;
  }
}

export class MissingConfigError extends HarnessError {
  constructor(code: "MISSING_API_KEY" | "MISSING_MODEL_CONFIG" | "UNSUPPORTED_PROVIDER", message: string) {
    super(code, message);
  }
}

export class WorkspaceBoundaryError extends HarnessError {
  constructor(targetPath: string, repoRoot: string) {
    super("WORKSPACE_BOUNDARY", `Path "${targetPath}" escapes workspace root "${repoRoot}".`);
  }
}

export class PermissionDeniedError extends HarnessError {
  constructor(reason: string) {
    super("PERMISSION_DENIED", reason);
  }
}

export class MaxIterationsReachedError extends HarnessError {
  constructor(maxIterations: number) {
    super("MAX_ITERATIONS_REACHED", `Agent loop reached maximum of ${maxIterations} iterations.`);
  }
}

export class MaxDepthReachedError extends HarnessError {
  constructor(maxDepth: number) {
    super("MAX_DEPTH_REACHED", `Subagent delegation depth limit (${maxDepth}) reached.`);
  }
}

export class LlmTransientError extends HarnessError {
  readonly statusCode?: number;

  constructor(message: string, statusCode?: number, options?: ErrorOptions) {
    super("LLM_TRANSIENT_FAILURE", message, options);
    this.statusCode = statusCode;
  }
}

export class LlmQuotaExceededError extends HarnessError {
  constructor(message = "Gemini API quota exceeded (429 RESOURCE_EXHAUSTED).") {
    super("LLM_QUOTA_EXCEEDED", message);
  }
}

export class ContextLengthExceededError extends HarnessError {
  constructor(message = "Prompt exceeds the model context window even after compaction.") {
    super("CONTEXT_LENGTH_EXCEEDED", message);
  }
}
