import { useMemo } from "react";
import { selectActiveTab, useTabsStore, type TabModel } from "../../features/tabs";

/** The note the focused pane's active tab displays. */
export interface ActiveNote {
  path: string;
  name: string;
}

function toActiveNote(tab: TabModel | null): ActiveNote | null {
  if (!tab || tab.path.startsWith("view://") || tab.path.startsWith("folder://")) {
    return null;
  }
  return { path: tab.path, name: tab.title };
}

/**
 * The active note, derived from the tabs store — the single owner of which
 * pane and tab are active. Returns null when no tab is open.
 */
export function useActiveNote(enabled = true): ActiveNote | null {
  const tab = useTabsStore((s) => (enabled ? selectActiveTab(s) : null));
  return useMemo(() => toActiveNote(tab), [tab]);
}

/** Imperative read of the same value for callbacks outside render. */
export function getActiveNote(): ActiveNote | null {
  return toActiveNote(selectActiveTab(useTabsStore.getState()));
}

/** True when `paneId` is the pane holding focus. */
export function isActiveEditorPane(paneId?: string): boolean {
  if (!paneId) return false;
  return useTabsStore.getState().activePaneId === paneId;
}
