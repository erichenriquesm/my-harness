export type TaskStatus = "pending" | "in_progress" | "completed" | "failed";

export interface TaskPlanItem {
  readonly id: string;
  readonly title: string;
  readonly status: TaskStatus;
}

export interface TaskPlan {
  readonly items: readonly TaskPlanItem[];
}
