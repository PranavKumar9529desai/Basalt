/**
 * Legacy row actions facade (lazy UI entry). Pure cross-note task-row I/O
 * lives in `taskRowService.ts`; the modal store stays UI-side.
 */
import { TaskRowService } from "./taskRowService";
import { useTaskModalStore } from "../store";

const service = new TaskRowService();

/** Read a single task line's parsed components (for the edit modal). */
export function getTaskLine(path: string, line: number) {
  return service.getTaskLine(path, line);
}

/** Toggle a task's checkbox at (path, line) — 1-indexed line number. */
export function toggleTaskRow(
  path: string,
  line: number,
  statusSequence?: string[],
  expectedLine?: string,
): Promise<string | null> {
  return service.toggleTaskRow(path, line, statusSequence, expectedLine);
}

/** Open the create/edit modal targeting the task at (path, line). */
export function editTaskRow(path: string, line: number): void {
  useTaskModalStore.getState().openEdit({ path, line });
}
