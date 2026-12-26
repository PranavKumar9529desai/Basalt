/**
 * Row-action facade (lazy UI entry). Pure cross-note task-row I/O lives in
 * `taskRowService.ts`; the active runtime injects its query port through the
 * shell-owned task context.
 */
import { TaskRowService } from "./taskRowService";
import { getTaskContext } from "./taskContext";
import { getTasksFeatureState } from "./tasksFeatureState";
import type { TaskModalStore } from "../store";

function rowService(): TaskRowService {
  const state = getTasksFeatureState();
  if (state) return state.getRowService();
  return new TaskRowService(() => {
    const queries = getTaskContext().getQueries?.();
    if (!queries) throw new Error("Task queries are not configured.");
    return queries;
  });
}

/** Read a single task line's parsed components (for the edit modal). */
export function getTaskLine(path: string, line: number) {
  return rowService().getTaskLine(path, line);
}

/** Toggle a task's checkbox at (path, line) — 1-indexed line number. */
export function toggleTaskRow(
  path: string,
  line: number,
  statusSequence?: string[],
  expectedLine?: string,
): Promise<string | null> {
  return rowService().toggleTaskRow(path, line, statusSequence, expectedLine);
}

/** Open the create/edit modal targeting the task at (path, line). */
export function editTaskRow(
  path: string,
  line: number,
  store: TaskModalStore,
): void {
  store.getState().openEdit({ path, line });
}
