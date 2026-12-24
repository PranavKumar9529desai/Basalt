import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import type { TaskLineResult } from "@workspace/platform";

export interface TaskRowQueriesPort {
  getTaskLine(args: { path: string; line_number: number }): Promise<TaskLineResult>;
  toggleTask(args: {
    path: string;
    line_number: number;
    expected_line: string | null;
    status_sequence: string[] | null;
  }): Promise<string>;
}

export function defaultTaskRowQueries(): TaskRowQueriesPort {
  return {
    getTaskLine: (args) =>
      getViewEndpoints().queries
        .get_task_line(args)
        .then(expectSuccess) as Promise<TaskLineResult>,
    toggleTask: (args) =>
      getViewEndpoints().queries
        .toggle_task(args)
        .then(expectSuccess) as Promise<string>,
  };
}

/**
 * Pure task-row service (ADR-040): cross-note reads/toggles go through the
 * injected query port. The legacy `rowActions.ts` adapter binds the view
 * endpoint table; runtime activation binds the same service to a memory/test
 * port.
 */
export class TaskRowService {
  private generation = 0;
  private disposed = false;

  constructor(
    private readonly queries: () => TaskRowQueriesPort = defaultTaskRowQueries,
  ) {}

  async getTaskLine(path: string, line: number): Promise<TaskLineResult> {
    if (this.disposed) {
      throw new Error("TaskRowService disposed");
    }
    return this.queries().getTaskLine({ path, line_number: line });
  }

  /**
   * Toggle a task's checkbox at (path, line) — 1-indexed line number.
   * A reset/dispose fences an in-flight toggle so a stale result is dropped.
   */
  async toggleTaskRow(
    path: string,
    line: number,
    statusSequence?: string[],
    expectedLine?: string,
  ): Promise<string | null> {
    if (this.disposed) return null;
    const generation = this.generation;
    try {
      const next = await this.queries().toggleTask({
        path,
        line_number: line,
        expected_line: expectedLine ?? null,
        status_sequence: statusSequence ?? null,
      });
      if (this.disposed || generation !== this.generation) return null;
      return next;
    } catch (err) {
      if (this.disposed || generation !== this.generation) return null;
      console.error("[tasks] toggle_task failed:", err);
      return null;
    }
  }

  /** Fence in-flight operations (vault/workspace reset). */
  reset(): void {
    this.generation += 1;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation += 1;
  }
}
