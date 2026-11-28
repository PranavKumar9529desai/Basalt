/**
 * Plain (non-hook) row actions for ```tasks widget rows — the seams the shell
 * injects into leaf services and the editor wires to the DOM widget. The
 * source document is the source of truth, but a query row can live in a
 * DIFFERENT note than the one being edited, so cross-note mutations go
 * through Rust (`toggle_task` read-modify-write + reindex, same pipeline as
 * the task commands) rather than a CM6 transaction.
 */
import { expectSuccess, queries } from "@workspace/platform";
import type { TaskLineResult } from "../types";
import { useTaskModalStore } from "../store";

/** Read a single task line's parsed components (for the edit modal). */
export async function getTaskLine(
  path: string,
  line: number,
): Promise<TaskLineResult> {
  const result = await queries
    .get_task_line({ path, line_number: line })
    .then(expectSuccess);
  return {
    raw: result.raw,
    status_char: result.status_char,
    description: result.description,
    signifiers: {
      priority: result.signifiers.priority ?? undefined,
      due: result.signifiers.due ?? undefined,
      scheduled: result.signifiers.scheduled ?? undefined,
      start: result.signifiers.start ?? undefined,
      created: result.signifiers.created ?? undefined,
      recurrence: result.signifiers.recurrence ?? undefined,
      tags: result.signifiers.tags,
    },
  };
}

/** Toggle a task's checkbox at (path, line) — 1-indexed line number.
 *  Cross-note query rows can live in a DIFFERENT note than the one being
 *  edited, so the mutation goes through Rust (toggle_task read-modify-write
 *  + reindex) instead of a CM6 transaction; this function's thin IPC
 *  round-trip returns the new status to the caller. The editor clears its
 *  widget cache as a *consequence* of the vault-change event the Rust write
 *  emits — that event is the notification that keeps live-preview state
 *  consistent, not the reason this call exists. */
export async function toggleTaskRow(
  path: string,
  line: number,
  statusSequence?: string[],
  expectedLine?: string,
): Promise<string | null> {
  try {
    return await queries
      .toggle_task({
        path,
        line_number: line,
        expected_line: expectedLine ?? null,
        status_sequence: statusSequence ?? null,
      })
      .then(expectSuccess);
  } catch (err) {
    console.error("[tasks] toggle_task failed:", err);
    return null;
  }
}

/** Open the create/edit modal targeting the task at (path, line). */
export function editTaskRow(path: string, line: number): void {
  useTaskModalStore.getState().openEdit({ path, line });
}
