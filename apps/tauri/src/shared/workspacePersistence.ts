import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef } from "react";
import { getPinnedCommands } from "@workspace/commands";
import { useRecentsStore, useTabsStore } from "../features/tabs";
import { useTemplatePickerStore } from "../features/templates";
import { useVaultTreeStore } from "../features/vault";
import type { WorkspaceSnapshot } from "../features/vault/types";
import type { PersistedGraphState } from "../features/graph/types";

let currentTreeExpandedFolders: string[] = [];
let currentGraphStates: Record<string, PersistedGraphState> = {};
let saveTimer: number | null = null;
let inFlightSave: Promise<void> = Promise.resolve();
let isHydrating = false;
export const DEFAULT_WORKSPACE_SAVE_DEBOUNCE_MS = 1000;

/**
 * Execute a callback while suppressing debounced persistence saves.
 * Used during bootstrapSession so store hydration does not queue an auto-save.
 */
export function withHydrationLock<T>(fn: () => T): T {
  isHydrating = true;
  try {
    return fn();
  } finally {
    isHydrating = false;
  }
}

export function initWorkspaceSnapshot(snapshot?: WorkspaceSnapshot): void {
  useRecentsStore.getState().setRecents(snapshot?.recentFiles ?? []);
  clearTimeout(saveTimer as number);
  saveTimer = null;
  currentTreeExpandedFolders = [...(snapshot?.treeExpandedFolders ?? [])];
  currentGraphStates = { ...snapshot?.graphStates };
  useTemplatePickerStore.setState({
    recentTemplates: [...(snapshot?.recentTemplates ?? [])],
  });
}

useRecentsStore.subscribe(() => {
  if (isHydrating) return;
  triggerWorkspaceSave();
});

useVaultTreeStore.subscribe((state, prev) => {
  if (isHydrating) return;
  if (state.openFolders !== prev.openFolders) {
    currentTreeExpandedFolders = Array.from(state.openFolders);
    triggerWorkspaceSave();
  }
});

export function setWorkspaceTreeExpandedFolders(folders: string[]): void {
  currentTreeExpandedFolders = [...folders];
  triggerWorkspaceSave();
}

export function setWorkspaceGraphState(
  tabPath: string,
  state: unknown | null,
): void {
  if (state === null) {
    delete currentGraphStates[tabPath];
  } else if (typeof state === "object") {
    currentGraphStates[tabPath] = state as PersistedGraphState;
  }
  triggerWorkspaceSave();
}

export function getWorkspaceGraphState(
  tabPath: string,
): PersistedGraphState | undefined {
  return currentGraphStates[tabPath];
}

export function triggerWorkspaceSave(debounceMs = DEFAULT_WORKSPACE_SAVE_DEBOUNCE_MS): void {
  if (isHydrating) return;
  clearTimeout(saveTimer as number);
  saveTimer = window.setTimeout(() => {
    void flushWorkspaceSaveNow();
  }, debounceMs);
}

export async function flushWorkspaceSaveNow(): Promise<void> {
  clearTimeout(saveTimer as number);
  saveTimer = null;

  const snapshot: WorkspaceSnapshot = {
    version: 1,
    tabs: useTabsStore.getState().toWorkspaceSnapshot(),
    pinnedCommands: getPinnedCommands(),
    treeExpandedFolders: [...currentTreeExpandedFolders],
    graphStates: { ...currentGraphStates },
    recentTemplates: useTemplatePickerStore.getState().recentTemplates,
    recentFiles: useRecentsStore.getState().paths,
  };

  inFlightSave = inFlightSave
    .catch(() => {})
    .then(() => invoke<void>("save_workspace_snapshot", { snapshot }))
    .catch((error) => {
      console.error("[workspace] failed to persist workspace snapshot:", error);
    });
  await inFlightSave;
}

export interface WorkspacePersistenceOptions {
  debounceMs?: number;
  enabled?: boolean;
}

/**
 * Hook mounted in Boot to subscribe to tabs store structural mutations
 * and flush the unified workspace snapshot.
 */
export function useWorkspacePersistence({
  debounceMs = DEFAULT_WORKSPACE_SAVE_DEBOUNCE_MS,
  enabled = true,
}: WorkspacePersistenceOptions = {}): void {
  const persistVersion = useTabsStore((state) => state.persistVersion);
  const isFirstMount = useRef(true);

  useEffect(() => {
    if (!enabled) return;
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }
    triggerWorkspaceSave(debounceMs);
  }, [debounceMs, enabled, persistVersion]);

  useEffect(() => {
    return () => {
      if (saveTimer !== null) void flushWorkspaceSaveNow();
    };
  }, []);
}
