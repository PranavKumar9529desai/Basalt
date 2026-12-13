/**
 * Shell-owned wiring for the vault UI, lifted out of the deleted AppProvider.
 *
 * `useActiveNoteTab` stays a hook so any consumer selects the same single
 * tab record and never the whole tabs/root records. Once the imperative
 * runtime is booted it projects the active leaf; before that it reads the
 * legacy tabs store (unit tests, pre-boot surfaces).
 */
import { useMemo, useSyncExternalStore } from "react";
import { selectActiveTab, useTabsStore } from "../../features/tabs";
import type { TabModel } from "../../features/tabs";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { leafToTabModel } from "../actions/workspaceLeaves";

function snapshotKey(): string {
  const runtime = getAppRuntime();
  if (runtime) {
    const leaf = runtime.workspace.activeLeaf;
    return leaf
      ? `${leaf.id}:${runtime.workspace.getChangeVersion()}`
      : `none:${runtime.workspace.getChangeVersion()}`;
  }
  return "legacy";
}

/** The tab rendering the active note in the focused pane, if any. */
export function useActiveNoteTab(): TabModel | null {
  const legacyTab = useTabsStore(selectActiveTab);
  const subscribe = useMemo(
    () => (onStoreChange: () => void) => {
      const runtime = getAppRuntime();
      if (runtime) return runtime.workspace.subscribe(onStoreChange);
      return useTabsStore.subscribe(() => onStoreChange());
    },
    [],
  );
  const key = useSyncExternalStore(subscribe, snapshotKey, snapshotKey);
  const runtimeTab = useMemo(() => {
    void key;
    const runtime = getAppRuntime();
    if (!runtime) return null;
    const leaf = runtime.workspace.activeLeaf;
    return leaf ? leafToTabModel(leaf) : null;
  }, [key]);
  return getAppRuntime() ? runtimeTab : legacyTab;
}
