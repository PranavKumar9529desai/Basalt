import type { WorkspaceSnapshot } from "../../vault/types";

import { useTabsStore } from "../store";
import { isRestorableTabSnapshot } from "./snapshotShape";

export interface RestoreWorkspaceOptions {
  workspace?: WorkspaceSnapshot;
  vaultPath?: string;
}

/**
 * Restores the previous session's tab layout from the persisted workspace
 * snapshot.
 *
 * Runs from the route loader — BEFORE React's first render — so the workspace
 * commits already laid out. Restoring in a post-commit effect instead forced
 * a second full render inside the Shell-committed → first-paint window
 * (~120 ms of the TTI tail on a 25k restore).
 *
 * A snapshot that fails structural validation is rejected here and the store
 * keeps its registry defaults. Hydration trusts its input (`group.tabIds`,
 * `node.children`), so letting a malformed snapshot through throws in the
 * loader and the workspace cannot load at all.
 */
export function restoreTabWorkspace({
  workspace,
  vaultPath: _vaultPath,
}: RestoreWorkspaceOptions = {}): void {
  const snapshot = workspace?.tabs;
  if (!isRestorableTabSnapshot(snapshot)) {
    if (snapshot !== undefined && snapshot !== null) {
      console.warn(
        "[tabs] ignoring malformed persisted workspace layout; kept defaults",
      );
    }
    useTabsStore.getState().reset();
    return;
  }
  useTabsStore.getState().hydrateFromWorkspaceSnapshot(snapshot);
}
