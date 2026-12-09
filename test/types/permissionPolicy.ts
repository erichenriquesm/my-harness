import type { PermissionEvaluationInput } from "../../src/core/types.ts";

export type TestPermissionInput = Omit<PermissionEvaluationInput, "repoRoot">;
