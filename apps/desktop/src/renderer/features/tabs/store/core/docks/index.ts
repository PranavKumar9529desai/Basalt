/**
 * docks — DocksSlice (ADR-043). Obsidian-style side docks: a vertical stack
 * of dock groups, each with its own icon-only tab strip and one active view,
 * plus close/reorder/pin, collapse-to-rail, and boot defaults.
 *
 * State lives in the tabs workspace store because docks are workspace
 * layout — same persistence path as panes. The slice is pure zustand state
 * mutation; rendering (SideDock, DockGroupStrip) lives in
 * app-shell / packages/ui.
 */
export { createDocksSlice } from "./slice";
export type { DocksSlice } from "./types";
export { backfillDockDefaults, baseDockState } from "./baseState";
export { sanitizeDockState } from "./sanitize";
