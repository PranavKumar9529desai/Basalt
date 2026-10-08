import { invoke } from "@tauri-apps/api/core";

import type {
  TabsWorkspaceSnapshot,
  TabsWorkspaceSnapshotV2,
} from "../types";
import { useTabsStore } from "../store";

interface UseTabPersistenceOptions {
  workspace?: Record<string, unknown>;
  workspaceKey?: string;
}

function isTabSnapshot(value: unknown): value is TabsWorkspaceSnapshot {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<TabsWorkspaceSnapshot>;
  // v2 = split-pane layout root (ADR-032); v1 = legacy flat `panes` format.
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
  workspaceKey = "tabsWorkspace",
}: UseTabPersistenceOptions = {}): void {
  const maybeSnapshot = workspace?.[workspaceKey];
  if (!isTabSnapshot(maybeSnapshot)) return;
  useTabsStore.getState().hydrateFromWorkspaceSnapshot(maybeSnapshot);
  // ADR-051 migration: legacy rightSidebarOpen=true (Tier 3 workspace key)
  // → open the right dock, then zero the key so it can't re-apply on later
  // boots. Only when the snapshot carries no dock layout yet (upgrade path) —
  // a persisted dock state wins over the legacy key.
  const snapshotDocks = (maybeSnapshot as Partial<TabsWorkspaceSnapshotV2>)
    .docks;
  if (!snapshotDocks?.right && workspace?.rightSidebarOpen === true) {
    const state = useTabsStore.getState();
    if (state.docks.right?.collapsed === true) {
      state.dockSetCollapsed("right", false);
    }
    void invoke("set_workspace_key", {
      key: "rightSidebarOpen",
      value: false,
    });
  }
}
