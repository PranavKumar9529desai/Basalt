/**
 * Plain (non-hook) row actions for ```tasks widget rows — the seams the shell
 * injects into leaf services and the editor wires to the DOM widget. The
 * source document is the source of truth, but a query row can live in a
 * DIFFERENT note than the one being edited, so cross-note mutations go
 * through Rust (`toggle_task` read-modify-write + reindex, same pipeline as
 * the task commands) rather than a CM6 transaction.
 */
import { invoke } from "@tauri-apps/api/core";
import type { TaskLineResult } from "../types";
import { useTaskModalStore } from "../store";

/** Read a single task line's parsed components (for the edit modal). */
export async function getTaskLine(
  path: string,
  line: number,
): Promise<TaskLineResult> {
  return invoke<TaskLineResult>("get_task_line", { path, lineNumber: line });
}

/** Toggle a task's checkbox at (path, line) — 1-indexed line number.
 *  Returns the new status name (the editor clears its widget cache on the
 *  vault-change event the Rust write triggers). */
export async function toggleTaskRow(
  path: string,
  line: number,
  statusSequence?: string[],
): Promise<string | null> {
  try {
    return await invoke<string>("toggle_task", {
      path,
      lineNumber: line,
      statusSequence,
    });
  } catch (err) {
    console.error("[tasks] toggle_task failed:", err);
    return null;
  }
}

/** Open the create/edit modal targeting the task at (path, line). */
export function editTaskRow(path: string, line: number): void {
  useTaskModalStore.getState().openEdit({ path, line });
}
