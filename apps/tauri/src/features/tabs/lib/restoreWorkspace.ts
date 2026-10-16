import type { WorkspaceSnapshot } from "../../vault/types";

import type { TabsWorkspaceSnapshot } from "../types";
import { useTabsStore } from "../store";

export interface RestoreWorkspaceOptions {
  workspace?: WorkspaceSnapshot;
  vaultPath?: string;
}

function isTabSnapshot(value: unknown): value is TabsWorkspaceSnapshot {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<TabsWorkspaceSnapshot>;
  // v2 = split-pane layout root (ADR-025); v1 = legacy flat `panes` format.
  if (candidate.version === 2) return candidate.root !== undefined;
  if (candidate.version !== 1) return false;
  return (
    Array.isArray(candidate.panes) ||
    Array.isArray(candidate.groups) ||
    Array.isArray(candidate.groupOrder)
  );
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
 * Malformed/absent snapshots are left to the store's registry defaults.
 */
export function restoreTabWorkspace({
  workspace,
  vaultPath: _vaultPath,
}: RestoreWorkspaceOptions = {}): void {
  const snapshot = workspace?.tabs;
  if (!isTabSnapshot(snapshot)) {
    useTabsStore.getState().reset();
    return;
  }
  useTabsStore.getState().hydrateFromWorkspaceSnapshot(snapshot);
}
