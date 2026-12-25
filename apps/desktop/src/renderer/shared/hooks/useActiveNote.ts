import { getAppRuntime } from "../actions/appRuntimeRef";

/** The note the focused pane's active leaf displays. */
export interface ActiveNote {
  path: string;
  name: string;
}

/** Imperative read of the active note (the most recent navigation leaf). */
export function getActiveNote(): ActiveNote | null {
  const note = getAppRuntime()?.workspace.getActiveNote() ?? null;
  return note ? { path: note.path, name: note.name } : null;
}

/**
 * True when `leafId` names the leaf holding focus. Editors register by leaf
 * id (non-stacked panes mount every tab at once), so the leaf id is the only
 * key.
 */
export function isActiveEditorLeaf(leafId?: string): boolean {
  if (!leafId) return false;
  const active = getAppRuntime()?.workspace.activeLeaf;
  return active ? active.id === leafId : false;
}
