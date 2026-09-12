import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef } from "react";
import { useTabsStore } from "../store";
import type { TabsWorkspaceSnapshot, TabsWorkspaceSnapshotV2 } from "../types";

interface UseTabPersistenceOptions {
  workspace?: Record<string, unknown>;
  workspaceKey?: string;
  debounceMs?: number;
  enabled?: boolean;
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
 * Subscribes to `persistVersion` instead of the full `tabs`/`pane` objects.
 *
 * This avoids re-rendering the parent component on every `markTabDirty` call
 * (which fires on every keystroke). Structural mutations and active-tab
 * changes bump `persistVersion`; dirty state remains out of the workspace
 * persistence path because the editor document cache is separate.
 */
export function useTabPersistence({
  workspace,
  workspaceKey = "tabsWorkspace",
  debounceMs = 400,
  enabled = true,
}: UseTabPersistenceOptions = {}) {
  const hydrateFromWorkspaceSnapshot = useTabsStore(
    (state) => state.hydrateFromWorkspaceSnapshot,
  );
  const persistVersion = useTabsStore((state) => state.persistVersion);

  const restoredRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!enabled || restoredRef.current) return;
    const maybeSnapshot = workspace?.[workspaceKey];
    if (isTabSnapshot(maybeSnapshot)) {
      hydrateFromWorkspaceSnapshot(maybeSnapshot);
      // ADR-051 migration: legacy rightSidebarOpen=true (Tier 3 workspace
      // key) → open the right dock, then zero the key so it can't re-apply
      // on later boots. Only when the snapshot carries no dock layout yet
      // (upgrade path) — a persisted dock state wins over the legacy key.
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
    restoredRef.current = true;
  }, [enabled, hydrateFromWorkspaceSnapshot, workspace, workspaceKey]);

  useEffect(() => {
    if (!enabled || !restoredRef.current) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      const snapshot = useTabsStore.getState().toWorkspaceSnapshot();
      invoke("set_workspace_key", {
        key: workspaceKey,
        value: snapshot,
      }).catch((error) => {
        console.error("[tabs] failed to persist tabs workspace:", error);
      });
    }, debounceMs);

    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, [debounceMs, enabled, persistVersion, workspaceKey]);
}
