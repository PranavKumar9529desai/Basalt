import { useMemo, useSyncExternalStore } from "react";
import {
  selectActiveTab,
  useTabsStore,
  type TabModel,
} from "../../features/tabs";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { leafPath, leafTitle, paneIdOfLeaf } from "../actions/workspaceLeaves";

/** The note the focused pane's active tab displays. */
export interface ActiveNote {
  path: string;
  name: string;
}

function toActiveNote(tab: TabModel | null): ActiveNote | null {
  if (
    !tab ||
    tab.path.startsWith("view://") ||
    tab.path.startsWith("folder://")
  ) {
    return null;
  }
  return { path: tab.path, name: tab.title };
}

function snapshotKey(enabled: boolean): string {
  if (!enabled) return "";
  const runtime = getAppRuntime();
  if (runtime) {
    const leaf =
      runtime.workspace.mostRecentNavigationLeaf ??
      runtime.workspace.activeLeaf;
    if (!leaf || !runtime.workspace.isNavigationView(leaf.viewType)) return "";
    const path = leafPath(leaf);
    if (!path || path.startsWith("view://") || path.startsWith("folder://")) {
      return "";
    }
    return JSON.stringify([path, leafTitle(leaf)]);
  }
  const tab = selectActiveTab(useTabsStore.getState());
  const note = toActiveNote(tab);
  return note ? JSON.stringify([note.path, note.name]) : "";
}

/**
 * The active note: the most recent navigation leaf of the imperative
 * workspace once booted (falling back to the legacy tabs store before
 * that). Subscribing to the workspace keeps dock tool views silent while
 * they are hidden and collapsed.
 */
export function useActiveNote(enabled = true): ActiveNote | null {
  const subscribe = useMemo(
    () => (onStoreChange: () => void) => {
      const runtime = getAppRuntime();
      if (runtime) return runtime.workspace.subscribe(onStoreChange);
      return useTabsStore.subscribe(() => onStoreChange());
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
  const runtime = getAppRuntime();
  if (runtime) {
    const leaf =
      runtime.workspace.mostRecentNavigationLeaf ??
      runtime.workspace.activeLeaf;
    if (!leaf || !runtime.workspace.isNavigationView(leaf.viewType))
      return null;
    const path = leafPath(leaf);
    if (!path || path.startsWith("view://") || path.startsWith("folder://")) {
      return null;
    }
    return { path, name: leafTitle(leaf) };
  }
  return toActiveNote(selectActiveTab(useTabsStore.getState()));
}

/** True when `paneId` is the pane holding focus. */
export function isActiveEditorPane(paneId?: string): boolean {
  if (!paneId) return false;
  const runtime = getAppRuntime();
  if (runtime) {
    const active = runtime.workspace.activeLeaf;
    return active ? paneIdOfLeaf(active) === paneId : false;
  }
  return useTabsStore.getState().activePaneId === paneId;
}
