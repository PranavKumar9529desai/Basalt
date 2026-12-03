import { getPinnedCommands } from "@workspace/commands";
import { expectSuccess, queries } from "@workspace/platform";
import { viewStateRegistry } from "@workspace/views";
import { useEffect, useRef } from "react";
import { useGraphPersistedStatesStore } from "../../features/graph";
import type { PersistedGraphState } from "../../features/graph/types";
import {
  useRecentsStore,
  useTabsStore,
  type LeafViewState,
} from "../../features/tabs";
import { useTemplatePickerStore } from "../../features/templates";
import { useVaultTreeStore } from "../../features/vault";
import type { WorkspaceSnapshot } from "../../features/vault/types";
import {
  createWorkspaceSnapshotWriter,
  DEFAULT_WORKSPACE_SAVE_DEBOUNCE_MS,
  type FlushVerdict,
  type WorkspaceSnapshotReader,
  type WorkspaceSnapshotWriterSink,
} from "../services/workspaceSnapshotWriter";

const ownerSnapshotReader: WorkspaceSnapshotReader = (() => {
  let lastContent: string | null = null;
  let revision = 0;

  return {
    read() {
      const snapshot: WorkspaceSnapshot = {
        version: 1,
        tabs: useTabsStore.getState().toWorkspaceSnapshot(),
        pinnedCommands: getPinnedCommands(),
        treeExpandedFolders: Array.from(
          useVaultTreeStore.getState().openFolders,
        ),
        graphStates: { ...useGraphPersistedStatesStore.getState().states },
        recentTemplates: [...useTemplatePickerStore.getState().recentTemplates],
        recentFiles: [...useRecentsStore.getState().paths],
      };
      const content = JSON.stringify(snapshot);
      if (content !== lastContent) {
        lastContent = content;
        revision += 1;
      }
      return { snapshot, revision };
    },
  };
})();

const snapshotSink: WorkspaceSnapshotWriterSink = {
  async write(snapshot, options) {
    await queries
      .save_workspace_snapshot({
        snapshot: snapshot as unknown as Parameters<
          typeof queries.save_workspace_snapshot
        >[0]["snapshot"],
        immediate: options.immediate,
      })
      .then(expectSuccess);
  },
};

async function harvestViewStates(): Promise<void> {
  const harvested = viewStateRegistry.harvestAll();
  const currentTabs = useTabsStore.getState().tabs;
  const mementoWrites: Promise<void>[] = [];

  for (const [tabId, vs] of Object.entries(harvested)) {
    if (!vs || typeof vs !== "object") continue;
    useTabsStore.getState().setTabViewState(tabId, vs as LeafViewState);
    const tabPath = currentTabs[tabId]?.path;
    if (tabPath && !tabPath.startsWith("view://") && !tabPath.startsWith("folder://")) {
      mementoWrites.push(
        queries
          .save_file_memento({ path: tabPath, memento: vs })
          .then(expectSuccess),
      );
    }
  }
  await Promise.all(mementoWrites);
}

export const workspaceSnapshotWriter = createWorkspaceSnapshotWriter({
  reader: ownerSnapshotReader,
  sink: snapshotSink,
  prepare: harvestViewStates,
});

let subscriptionsInstalled = false;

// Installed from the boot path, not at module evaluation: these stores live in
// feature chunks that can still be initializing when this shared module is
// imported through a bundle cycle, and `.subscribe` on an uninitialized export
// throws before React mounts.
export function installWorkspaceSnapshotSubscriptions(): void {
  if (subscriptionsInstalled) return;
  subscriptionsInstalled = true;
  useRecentsStore.subscribe(() => workspaceSnapshotWriter.schedule());
  useTemplatePickerStore.subscribe(() => workspaceSnapshotWriter.schedule());
  useGraphPersistedStatesStore.subscribe((state, prev) => {
    if (state.states !== prev.states) workspaceSnapshotWriter.schedule();
  });
  useVaultTreeStore.subscribe((state, prev) => {
    if (state.openFolders !== prev.openFolders) {
      workspaceSnapshotWriter.schedule();
    }
  });
}

export function withHydrationLock<T>(fn: () => T): T {
  return workspaceSnapshotWriter.runWhileHydrating(fn);
}

export function initWorkspaceSnapshot(snapshot?: WorkspaceSnapshot): void {
  installWorkspaceSnapshotSubscriptions();
  workspaceSnapshotWriter.runWhileHydrating(() => {
    workspaceSnapshotWriter.reset();
    useRecentsStore.getState().setRecents(snapshot?.recentFiles ?? []);
    useGraphPersistedStatesStore
      .getState()
      .hydratePersistedStates(
        Object.fromEntries(
          Object.entries(snapshot?.graphStates ?? {}).filter(([, v]) => v !== undefined),
        ) as Record<string, PersistedGraphState>,
      );
    useTemplatePickerStore.setState({
      recentTemplates: [...(snapshot?.recentTemplates ?? [])],
    });
  });
}

export function triggerWorkspaceSave(
  debounceMs = DEFAULT_WORKSPACE_SAVE_DEBOUNCE_MS,
): void {
  workspaceSnapshotWriter.schedule(debounceMs);
}

export async function flushWorkspaceSaveNow(options?: {
  immediate?: boolean;
}): Promise<FlushVerdict> {
  return workspaceSnapshotWriter.flush(options);
}

export interface WorkspacePersistenceOptions {
  debounceMs?: number;
  enabled?: boolean;
}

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
      if (workspaceSnapshotWriter.isScheduled) {
        void workspaceSnapshotWriter.flush();
      }
    };
  }, []);
}
