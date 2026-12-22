import { useMemo, useSyncExternalStore } from "react";
import { getAppRuntime } from "../actions/appRuntimeRef";

/** The note the focused pane's active leaf displays. */
export interface ActiveNote {
  path: string;
  name: string;
}

function snapshotKey(enabled: boolean): string {
  if (!enabled) return "";
  const note = getAppRuntime()?.workspace.getActiveNote() ?? null;
  return note ? JSON.stringify([note.path, note.name]) : "";
}

/**
 * The active note: the most recent navigation leaf of the imperative
 * workspace, invalidated by the hub's active-note topic. Disabled consumers
 * such as hidden docks subscribe to nothing.
 */
export function useActiveNote(enabled = true): ActiveNote | null {
  const subscribe = useMemo(
    () => (onStoreChange: () => void) => {
      if (!enabled) return () => {};
      const events = getAppRuntime()?.app?.events;
      if (!events) return () => {};
      return events.on("workspace:active-note-changed", onStoreChange);
    },
    [enabled],
  );
  const key = useSyncExternalStore(
    subscribe,
    () => snapshotKey(enabled),
    () => snapshotKey(enabled),
  );
  return useMemo(() => {
    if (!key) return null;
    const [path, name] = JSON.parse(key) as [string, string];
    return path ? { path, name: name ?? path } : null;
  }, [key]);
}

/** Imperative read of the same value for callbacks outside render. */
export function getActiveNote(): ActiveNote | null {
  const note = getAppRuntime()?.workspace.getActiveNote() ?? null;
  return note ? { path: note.path, name: note.name } : null;
}

/**
 * True when `leafId` names the leaf holding focus. Editors register by
 * leaf id (non-stacked panes mount every tab at once), so the leaf id is
 * the only key.
 */
export function isActiveEditorLeaf(leafId?: string): boolean {
  if (!leafId) return false;
  const active = getAppRuntime()?.workspace.activeLeaf;
  return active ? active.id === leafId : false;
}
