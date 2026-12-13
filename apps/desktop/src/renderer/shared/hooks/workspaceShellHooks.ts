/**
 * Shell-owned wiring for the vault UI, lifted out of the deleted AppProvider.
 *
 * `useActiveNoteTab` projects the imperative workspace's active leaf into
 * the structural tab record legacy chrome reads.
 */
import { useMemo, useSyncExternalStore } from "react";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { leafToTabModel, type LeafTabModel } from "../actions/workspaceLeaves";

function snapshotKey(): string {
  const runtime = getAppRuntime();
  if (!runtime) return "none";
  const leaf = runtime.workspace.activeLeaf;
  return leaf
    ? `${leaf.id}:${runtime.workspace.getChangeVersion()}`
    : `none:${runtime.workspace.getChangeVersion()}`;
}

/** The tab record of the active leaf in the focused pane, if any. */
export function useActiveNoteTab(): LeafTabModel | null {
  const subscribe = useMemo(
    () => (onStoreChange: () => void) => {
      const runtime = getAppRuntime();
      return runtime ? runtime.workspace.subscribe(onStoreChange) : () => {};
    },
    [],
  );
  const key = useSyncExternalStore(subscribe, snapshotKey, snapshotKey);
  return useMemo(() => {
    void key;
    const leaf = getAppRuntime()?.workspace.activeLeaf;
    return leaf ? leafToTabModel(leaf) : null;
  }, [key]);
}
