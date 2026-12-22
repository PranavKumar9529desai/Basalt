import { useMemo, useSyncExternalStore } from "react";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { leafToTabModel, type LeafTabModel } from "../actions/workspaceLeaves";

function snapshotKey(): string {
  const runtime = getAppRuntime();
  if (!runtime) return "none";
  const workspace = runtime.workspace;
  const leaf = workspace.activeLeaf;
  return leaf ? `${leaf.id}:${leaf.stateVersion}` : `none:${workspace.activeLeaf?.id ?? ""}`;
}

/** The tab record of the active leaf in the focused pane, if any. */
export function useActiveNoteTab(): LeafTabModel | null {
  const subscribe = useMemo(
    () => (onStoreChange: () => void) => {
      const runtime = getAppRuntime();
      if (!runtime) return () => {};
      const events = runtime.app?.events;
      const offs = [
        events?.on("workspace:active-leaf-changed", onStoreChange),
        events?.on("workspace:active-note-changed", onStoreChange),
        events?.on("workspace:leaves-changed", onStoreChange),
      ].filter((off): off is () => void => typeof off === "function");
      return () => {
        for (const off of offs) off();
      };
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
