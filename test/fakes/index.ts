import type {
  ApprovalRequest,
  AuditLogEntry,
  LlmStreamEvent,
  LlmTurnInput,
  Session,
  SessionSummary,
  TaskPlan,
  ToolDefinition,
  ToolExecutionContext,
  ToolResult,
} from "../../src/core/types.ts";
import type {
  ApprovalPrompter,
  AuditLogger,
  Clock,
  IdGenerator,
  LlmProvider,
  SessionStore,
  ToolExecutor,
  ToolRegistry,
  UiRenderer,
} from "../../src/runtime/contracts.ts";

export class FakeClock implements Clock {
  private currentMs: number;

  constructor(initialIso = "2026-12-05T20:00:00.000Z") {
    this.currentMs = Date.parse(initialIso);
  }

  now(): Date {
    const date = new Date(this.currentMs);
    this.currentMs += 1000;
    return date;
  }
}

export class FakeIdGenerator implements IdGenerator {
  private counter = 0;

  next(): string {
    this.counter += 1;
    return `id_${this.counter}`;
  }
}

export type FakeTurnHandler = (
  input: LlmTurnInput,
  turnIndex: number,
  signal?: AbortSignal,
) => AsyncIterable<LlmStreamEvent> | Promise<readonly LlmStreamEvent[]>;

export class FakeLlmProvider implements LlmProvider {
  readonly calls: LlmTurnInput[] = [];
  private index = 0;
  private readonly handlers: FakeTurnHandler[];

  constructor(handlers: FakeTurnHandler[]) {
    this.handlers = handlers;
  }

  async *streamTurn(input: LlmTurnInput, signal?: AbortSignal): AsyncIterable<LlmStreamEvent> {
    this.calls.push(input);
    const handler = this.handlers[this.index];
    this.index += 1;

    if (!handler) {
      throw new Error(`FakeLlmProvider: no handler for call #${this.index}`);
    }

    const result = handler(input, this.index - 1, signal);
    if (Symbol.asyncIterator in Object(result)) {
      for await (const ev of result as AsyncIterable<LlmStreamEvent>) {
        yield ev;
      }
      return;
    }

    const events = await (result as Promise<readonly LlmStreamEvent[]>);
    for (const ev of events) {
      yield ev;
    }
  }
}

export class FakeApprovalPrompter implements ApprovalPrompter {
  readonly requests: ApprovalRequest[] = [];
  private readonly decision: "approve" | "deny";

  constructor(decision: "approve" | "deny" = "approve") {
    this.decision = decision;
  }

  async requestApproval(request: ApprovalRequest): Promise<"approve" | "deny"> {
    this.requests.push(request);
    return this.decision;
  }
}

export class FakeSessionStore implements SessionStore {
  readonly sessions = new Map<string, Session>();

  async save(session: Session): Promise<void> {
    this.sessions.set(`${session.repoRoot}::${session.id}`, session);
  }

  async findById(repoRoot: string, sessionId: string): Promise<Session | null> {
    return this.sessions.get(`${repoRoot}::${sessionId}`) ?? null;
  }

  async findLatest(repoRoot: string): Promise<Session | null> {
    const matching = [...this.sessions.values()].filter((s) => s.repoRoot === repoRoot);
    if (matching.length === 0) return null;
    matching.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return matching[0] ?? null;
  }

  async listByRepo(repoRoot: string): Promise<readonly SessionSummary[]> {
    return [...this.sessions.values()]
      .filter((s) => s.repoRoot === repoRoot)
      .map((s) => ({
        id: s.id,
        repoRoot: s.repoRoot,
        model: s.model,
        messageCount: s.messages.length,
        updatedAt: s.updatedAt,
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}

export class FakeAuditLogger implements AuditLogger {
  readonly entries: AuditLogEntry[] = [];

  async log(entry: AuditLogEntry): Promise<void> {
    this.entries.push(entry);
  }
}

export class FakeUiRenderer implements UiRenderer {
  readonly texts: string[] = [];
  readonly thoughts: string[] = [];
  readonly warnings: string[] = [];
  readonly toolResults: ToolResult[] = [];
  readonly plans: TaskPlan[] = [];

  onThoughtDelta(text: string): void {
    this.thoughts.push(text);
  }

  onTextDelta(text: string): void {
    this.texts.push(text);
  }

  onToolResult(result: ToolResult): void {
    this.toolResults.push(result);
  }

  onPlanUpdated(plan: TaskPlan): void {
    this.plans.push(plan);
  }

  onWarning(message: string): void {
    this.warnings.push(message);
  }
}

export class FakeToolExecutor implements ToolExecutor {
  readonly definition: ToolDefinition;
  readonly calls: Record<string, unknown>[] = [];
  private readonly fn: (args: Record<string, unknown>, context: ToolExecutionContext) => Promise<ToolResult>;

  constructor(
    name: string,
    fn: (args: Record<string, unknown>, context: ToolExecutionContext) => Promise<ToolResult>,
  ) {
    this.definition = {
      name,
      description: `Fake tool ${name}`,
      parametersJsonSchema: { type: "object", properties: {} },
    };
    this.fn = fn;
  }

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    this.calls.push(args);
    return this.fn(args, context);
  }
}

export class FakeToolRegistry implements ToolRegistry {
  private readonly map = new Map<string, ToolExecutor>();

  constructor(executors: readonly ToolExecutor[] = []) {
    for (const ex of executors) {
      this.map.set(ex.definition.name, ex);
    }
  }

  getDefinitions(): readonly ToolDefinition[] {
    return [...this.map.values()].map((ex) => ex.definition);
  }

  get(name: string): ToolExecutor | undefined {
    return this.map.get(name);
  }
}
