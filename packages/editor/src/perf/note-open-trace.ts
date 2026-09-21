/**
 * TEMP note-open window decomposition — DEV-only trace buffer (remove with
 * the 100KB cold-open hunt).
 *
 * The note-open bench (shared/benchmarks/noteOpen.ts) times the whole cold
 * open as one paint number; this buffer lets the controller (features/editor)
 * and the preview walk push per-stage marks that the spec drains and writes
 * into its report, so one run decomposes read IPC → EditorState.create →
 * setState → ready without a profiler or console copying.
 *
 * Added as a subpath export of this package so feature code (controller.ts,
 * walk.ts) and app shared code (the spec) share ONE buffer without a feature
 * importing shared/. `grep noteOpenTrace` to remove.
 */
export interface NoteOpenTraceMark {
  label: string;
  t: number;
}

const marks: NoteOpenTraceMark[] = [];
// Off by default. Only the note-open bench spec calls enable() — a plain dev
// session has no drainer, so auto-enabling would just accumulate marks in a
// closed-over buffer. `import.meta.env.DEV` had no real consumer (and breaks
// tsc, where the editor tsconfig doesn't know vite/client types).
let enabled = false;

export const noteOpenTrace = {
  /** The note-open spec calls this so trace also captures in the bench bin
   *  (plain prod builds never enable it → no collection, no leak). */
  enable(): void {
    enabled = true;
  },
  /** Clear before a measured rep starts. */
  reset(): void {
    marks.length = 0;
  },
  /** Record a stage boundary (no-op unless enabled). */
  mark(label: string): void {
    if (enabled) marks.push({ label, t: performance.now() });
  },
  /** Copy and clear; the spec formats these into its report. */
  drain(): NoteOpenTraceMark[] {
    const m = [...marks];
    marks.length = 0;
    return m;
  },
};
