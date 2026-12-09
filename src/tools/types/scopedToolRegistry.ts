export interface ScopedToolRegistryOptions {
  readonly allowedTools?: readonly string[];
  readonly depth: number;
  readonly maxDepth: number;
}
