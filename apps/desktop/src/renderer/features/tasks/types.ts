/**
 * Task feature domain types (ADR-040). Wire shapes of the task IPC surface
 * and the in-place edit target. Marker grammar classes live in lib/ with
 * their parser; store state lives in store.ts.
 */

/** Target of an in-place task edit (the task line in the active note). */
export interface TaskEditTarget {
  path: string;
  /** 1-based line number of the task checkbox. */
  line: number;
}
