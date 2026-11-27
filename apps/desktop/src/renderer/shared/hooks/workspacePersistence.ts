import { Throttler, RunOnceScheduler } from "@workspace/ui";
import {
  invoke,
  type WorkspaceSnapshot as PersistedWorkspaceSnapshot,
} from "@workspace/platform";
import { useEffect, useRef } from "react";
import { getPinnedCommands } from "@workspace/commands";
import { useRecentsStore, useTabsStore, type LeafViewState } from "../../features/tabs";
import { viewStateRegistry } from "@workspace/views";
import { useTemplatePickerStore } from "../../features/templates";
import { useVaultTreeStore } from "../../features/vault";
import type { WorkspaceSnapshot } from "../../features/vault/types";
import type { PersistedGraphState } from "../../features/graph/types";

let currentTreeExpandedFolders: string[] = [];
let currentGraphStates: Record<string, PersistedGraphState | undefined> = {};
const saveThrottler = new Throttler();
export const DEFAULT_WORKSPACE_SAVE_DEBOUNCE_MS = 1000;
const saveScheduler = new RunOnceScheduler(() => {
  void flushWorkspaceSaveNow();
}, DEFAULT_WORKSPACE_SAVE_DEBOUNCE_MS);
let isHydrating = false;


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
  saveScheduler.cancel();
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
  saveScheduler.schedule(debounceMs);
}

export async function flushWorkspaceSaveNow(options?: { immediate?: boolean }): Promise<void> {
  saveScheduler.cancel();

  // Harvest live viewstates from active leaves (Passive Harvest pattern)
  const harvested = viewStateRegistry.harvestAll();
  const currentTabs = useTabsStore.getState().tabs;
  for (const [tabId, vs] of Object.entries(harvested)) {
    if (vs && typeof vs === "object") {
      useTabsStore.getState().setTabViewState(tabId, vs as LeafViewState);
      const tabPath = currentTabs[tabId]?.path;
      if (tabPath && !tabPath.startsWith("view://")) {
        void invoke("save_file_memento", { path: tabPath, memento: vs });
      }
    }
  }

  const snapshot: PersistedWorkspaceSnapshot = {
    version: 1,
    tabs: useTabsStore.getState().toWorkspaceSnapshot(),
    pinnedCommands: getPinnedCommands(),
    treeExpandedFolders: [...currentTreeExpandedFolders],
    graphStates: { ...currentGraphStates },
    recentTemplates: useTemplatePickerStore.getState().recentTemplates,
    recentFiles: useRecentsStore.getState().paths,
  };

  try {
    await saveThrottler.queue(() =>
      invoke("save_workspace_snapshot", {
        snapshot,
        immediate: options?.immediate ?? false,
      }),
    );
  } catch (error) {
    if (error instanceof Error && error.message === "Superseded by newer task") {
      return;
    }
    console.error("[workspace] failed to persist workspace snapshot:", error);
  }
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
  const dockPersistVersion = useTabsStore((state) => state.dockPersistVersion);
  const isFirstMount = useRef(true);

  useEffect(() => {
    if (!enabled) return;
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }
    triggerWorkspaceSave(debounceMs);
  }, [debounceMs, enabled, persistVersion, dockPersistVersion]);

  useEffect(() => {
    return () => {
      if (saveScheduler.isScheduled) void flushWorkspaceSaveNow();
    };
  }, []);
}
