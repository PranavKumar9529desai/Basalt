import { invoke } from "@tauri-apps/api/core";

import type {
  SerializedLayoutNode,
  SerializedTab,
  TabsWorkspaceSnapshot,
  TabsWorkspaceSnapshotV2,
} from "../types";
import { migrateLegacyVaultPath } from "@workspace/ui";
import { useTabsStore } from "../store";

interface UseTabPersistenceOptions {
  workspace?: Record<string, unknown>;
  workspaceKey?: string;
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
function migrateSnapshotPaths(
  snapshot: TabsWorkspaceSnapshot,
  vaultPath: string,
): { snapshot: TabsWorkspaceSnapshot; changed: boolean } {
  let changed = false;
  const idMap = new Map<string, string>();
  const tabs: SerializedTab[] = [];

  for (const tab of snapshot.tabs) {
    const path = migrateLegacyVaultPath(vaultPath, tab.path);
    if (path === null || path === "") {
      changed = true;
      continue;
    }
    const oldIdPrefix = `tab:${tab.path}`;
    const isPathId =
      tab.id === oldIdPrefix || tab.id.startsWith(`${oldIdPrefix}#clone-`);
    const id = isPathId
      ? `tab:${path}${tab.id.slice(oldIdPrefix.length)}`
      : tab.id;
    idMap.set(tab.id, id);
    if (path !== tab.path || id !== tab.id) changed = true;

    const history = tab.history?.flatMap((entry) => {
      const historyPath = migrateLegacyVaultPath(vaultPath, entry.path);
      if (historyPath === null || historyPath === "") {
        changed = true;
        return [];
      }
      if (historyPath !== entry.path) changed = true;
      return [{ ...entry, path: historyPath }];
    });
    tabs.push({ ...tab, id, path, ...(history ? { history } : {}) });
  }

  const migrateId = (id: string | null): string | null =>
    id === null ? null : (idMap.get(id) ?? null);
  const migrateGroup = <T extends {
    tabIds: string[];
    activeTabId: string | null;
    previewTabId: string | null;
  }>(group: T): T => {
    const tabIds = group.tabIds.flatMap((id) => {
      const next = migrateId(id);
      return next === null ? [] : [next];
    });
    const activeTabId = migrateId(group.activeTabId);
    const previewTabId = migrateId(group.previewTabId);
    if (
      tabIds.length !== group.tabIds.length ||
      tabIds.some((id, index) => id !== group.tabIds[index]) ||
      activeTabId !== group.activeTabId ||
      previewTabId !== group.previewTabId
    ) {
      changed = true;
    }
    return { ...group, tabIds, activeTabId, previewTabId };
  };
  const migrateNode = (node: SerializedLayoutNode): SerializedLayoutNode =>
    node.type === "leaf"
      ? { ...node, tabGroup: migrateGroup(node.tabGroup) }
      : { ...node, children: node.children.map(migrateNode) };

  return {
    snapshot:
      snapshot.version === 2
        ? { ...snapshot, tabs, root: migrateNode(snapshot.root) }
        : {
            ...snapshot,
            tabs,
            panes: snapshot.panes?.map(migrateGroup),
            groups: snapshot.groups?.map(migrateGroup),
          },
    changed,
  };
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
  vaultPath,
}: UseTabPersistenceOptions = {}): void {
  const maybeSnapshot = workspace?.[workspaceKey];
  if (!isTabSnapshot(maybeSnapshot)) return;
  const migrated = vaultPath
    ? migrateSnapshotPaths(maybeSnapshot, vaultPath)
    : { snapshot: maybeSnapshot, changed: false };
  useTabsStore.getState().hydrateFromWorkspaceSnapshot(migrated.snapshot);
  if (migrated.changed) {
    void invoke("set_workspace_key", {
      key: workspaceKey,
      value: migrated.snapshot,
    }).catch((error) => {
      console.error("[tabs] failed to persist path migration:", error);
    });
  }
  // ADR-043 migration: legacy rightSidebarOpen=true (Tier 3 workspace key)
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
