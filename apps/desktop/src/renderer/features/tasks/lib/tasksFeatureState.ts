import {
  TaskRowService,
  type TaskRowQueriesPort,
} from "./taskRowService";

export interface TaskContext {
  getActivePath: () => string | null;
  getQueries?: () => TaskRowQueriesPort;
}

export const DEFAULT_TASK_CONTEXT: TaskContext = Object.freeze({
  getActivePath: () => null,
});

/** Vault-runtime-owned task context and row-action service. */
export interface TasksFeatureState {
  getContext(): TaskContext;
  setContext(next: TaskContext): void;
  getRowService(): TaskRowService;
  reset(): void;
  dispose(): void;
}

export function createTasksFeatureState(): TasksFeatureState {
  let context: TaskContext = DEFAULT_TASK_CONTEXT;
  const rowService = new TaskRowService(() => {
    const queries = context.getQueries?.();
    if (!queries) throw new Error("Task queries are not configured.");
    return queries;
  });
  const state: TasksFeatureState = {
    getContext: () => context,
    setContext: (next: TaskContext) => {
      context = next;
    },
    getRowService: () => rowService,
    reset(): void {
      rowService.reset();
    },
    dispose(): void {
      context = DEFAULT_TASK_CONTEXT;
      rowService.dispose();
    },
  };
  return state;
}

let activeTasksState: TasksFeatureState | null = createTasksFeatureState();

/** Install the active vault runtime's task state; null clears it. */
export function installTasksFeatureState(
  state: TasksFeatureState | null,
): void {
  activeTasksState = state;
}

export function getTasksFeatureState(): TasksFeatureState | null {
  return activeTasksState;
}
