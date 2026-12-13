import { useMemo, useSyncExternalStore } from "react";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { leafPath, leafTitle, paneIdOfLeaf } from "../actions/workspaceLeaves";

/** The note the focused pane's active leaf displays. */
export interface ActiveNote {
  path: string;
  name: string;
}

function activeNavigationLeafPath(): { path: string; name: string } | null {
  const runtime = getAppRuntime();
  if (!runtime) return null;
  const leaf =
    runtime.workspace.mostRecentNavigationLeaf ?? runtime.workspace.activeLeaf;
  if (!leaf || !runtime.workspace.isNavigationView(leaf.viewType)) return null;
  const path = leafPath(leaf);
  if (!path || path.startsWith("view://") || path.startsWith("folder://")) {
    return null;
  }
  return { path, name: leafTitle(leaf) };
}

function snapshotKey(enabled: boolean): string {
  if (!enabled) return "";
  const note = activeNavigationLeafPath();
  return note ? JSON.stringify([note.path, note.name]) : "";
}

/**
 * The active note: the most recent navigation leaf of the imperative
 * workspace. Subscribing to the workspace keeps dock tool views silent while
 * they are hidden and collapsed.
 */
export function useActiveNote(enabled = true): ActiveNote | null {
  const subscribe = useMemo(
    () => (onStoreChange: () => void) => {
      const runtime = getAppRuntime();
      return runtime ? runtime.workspace.subscribe(onStoreChange) : () => {};
    },
    [],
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
  return activeNavigationLeafPath();
}

/**
 * True when `paneId` names the leaf holding focus. Editors now register by
 * leaf id (non-stacked panes mount every tab at once), so the leaf id is the
 * primary key; the shared pane id still matches for legacy callers.
 */
export function isActiveEditorPane(paneId?: string): boolean {
  if (!paneId) return false;
  const active = getAppRuntime()?.workspace.activeLeaf;
  return active
    ? active.id === paneId || paneIdOfLeaf(active) === paneId
    : false;
}
