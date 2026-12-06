import { getPinnedCommands } from "@workspace/commands";
import { expectSuccess, queries } from "@workspace/platform";
import { DisposableStore, RunOnceScheduler, type IDisposable } from "@workspace/utils";
import { viewStateRegistry } from "@workspace/views";
import { shallow } from "zustand/shallow";
import {
  registerFileViewStateExitListener,
  useRecentsStore,
  useTabsStore,
  type LeafViewState,
} from "../../features/tabs";
import { useTemplateRecentsStore } from "../../features/templates";
import { useVaultTreeStore } from "../../features/vault";
import type { WorkspaceSnapshot } from "../../features/vault/types";

export const DEFAULT_WORKSPACE_SAVE_DEBOUNCE_MS = 1000;

export type FlushVerdict =
  | { status: "durable"; revision: number }
  | { status: "failed"; revision: number; reason: unknown };

function isPersistableFilePath(path: string | undefined): path is string {
  return Boolean(
    path && !path.startsWith("view://") && !path.startsWith("folder://"),
  );
}

export class WorkspacePersistence {
  private dirtyRevision = 0;
  private lastPersistedRevision = -1;
  private immediateRequestedVersion = 0;
  private lastImmediateVersion = 0;
  private hydrationDepth = 0;
  private paused = false;
  private sessionEpoch = 0;
  private inFlight: Promise<FlushVerdict> | null = null;
  private pendingFileViewStates = new Map<string, LeafViewState>();
  private readonly scheduler: RunOnceScheduler;

  constructor(private readonly debounceMs = DEFAULT_WORKSPACE_SAVE_DEBOUNCE_MS) {
    this.scheduler = new RunOnceScheduler(() => {
      void this.flush();
    }, this.debounceMs);
  }

  get isScheduled(): boolean {
    return this.scheduler.isScheduled;
  }

  markDirty(): void {
    this.dirtyRevision += 1;
  }

  schedule(delayMs = this.debounceMs): void {
    if (this.hydrationDepth > 0 || this.paused || this.scheduler.isDisposed) {
      return;
    }
    this.dirtyRevision += 1;
    this.scheduler.schedule(delayMs);
  }

  queueFileViewState(
    path: string | undefined,
    state: LeafViewState | undefined,
    options?: { scheduleSave?: boolean },
  ): void {
    if (!isPersistableFilePath(path) || !state) return;
    this.pendingFileViewStates.set(path, state);
    if (options?.scheduleSave) {
      this.schedule();
    }
  }

  runWhileHydrating<T>(fn: () => T): T {
    this.hydrationDepth += 1;
    this.scheduler.cancel();
    try {
      return fn();
    } finally {
      this.hydrationDepth -= 1;
    }
  }

  pause(): void {
    this.paused = true;
    this.scheduler.cancel();
  }

  resume(): void {
    this.paused = false;
  }

  reset(): void {
    this.scheduler.cancel();
    this.sessionEpoch += 1;
    this.dirtyRevision = 0;
    this.lastPersistedRevision = 0;
    this.immediateRequestedVersion = 0;
    this.lastImmediateVersion = 0;
    this.paused = false;
    this.pendingFileViewStates.clear();
  }

  init(snapshot?: WorkspaceSnapshot): void {
    this.runWhileHydrating(() => {
      this.reset();
      useRecentsStore.getState().setRecents(snapshot?.recentFiles ?? []);
      useTemplateRecentsStore
        .getState()
        .setRecents(snapshot?.recentTemplates ?? []);
    });
  }

  installSubscriptions(): IDisposable {
    const disposables = new DisposableStore();
    disposables.add({
      dispose: useTabsStore.subscribe(
        (s) => [s.persistVersion, s.dockPersistVersion] as const,
        ([pv, dv], [prevPv, prevDv]) => {
          if (pv !== prevPv || dv !== prevDv) {
            this.schedule();
          }
        },
        { equalityFn: shallow },
      ),
    });
    disposables.add({
      dispose: useRecentsStore.subscribe(
        (s) => s.paths,
        () => this.schedule(),
      ),
    });
    disposables.add({
      dispose: useTemplateRecentsStore.subscribe(
        (s) => s.recentTemplates,
        () => this.schedule(),
      ),
    });
    disposables.add({
      dispose: useVaultTreeStore.subscribe(
        (s) => s.openFolders,
        () => this.schedule(),
      ),
    });
    disposables.add(
      registerFileViewStateExitListener((path, viewState) => {
        this.queueFileViewState(path, viewState);
      }),
    );
    return disposables;
  }

  private buildSnapshotAndViewStates(): {
    snapshot: WorkspaceSnapshot;
    fileViewStates: Array<{ path: string; state: string }>;
  } {
    const harvested = viewStateRegistry.harvestAll();
    const tabsState = useTabsStore.getState();

    for (const [tabId, vs] of Object.entries(harvested)) {
      if (!vs || typeof vs !== "object") continue;
      const tabPath = tabsState.tabs[tabId]?.path;
      if (isPersistableFilePath(tabPath)) {
        this.pendingFileViewStates.set(tabPath, vs as LeafViewState);
      }
    }

    const tabsSnapshot = tabsState.toWorkspaceSnapshot(harvested);
    const snapshot: WorkspaceSnapshot = {
      version: 1,
      tabs: tabsSnapshot,
      pinnedCommands: getPinnedCommands(),
      treeExpandedFolders: Array.from(useVaultTreeStore.getState().openFolders),
      recentTemplates: [...useTemplateRecentsStore.getState().recentTemplates],
      recentFiles: [...useRecentsStore.getState().paths],
    };

    const fileViewStates = Array.from(this.pendingFileViewStates.entries()).map(
      ([path, vs]) => ({
        path,
        state: JSON.stringify(vs),
      }),
    );

    return { snapshot, fileViewStates };
  }

  private async writeNewest(): Promise<FlushVerdict> {
    const startEpoch = this.sessionEpoch;
    for (;;) {
      if (this.sessionEpoch !== startEpoch) {
        return {
          status: "failed",
          revision: this.lastPersistedRevision,
          reason: new Error("Session reset"),
        };
      }
      const targetImmediateVersion = this.immediateRequestedVersion;
      const immediate = targetImmediateVersion > this.lastImmediateVersion;
      const hasDirtyChanges =
        this.dirtyRevision > this.lastPersistedRevision ||
        this.pendingFileViewStates.size > 0;

      if (!immediate && !hasDirtyChanges) {
        return {
          status: "durable",
          revision: Math.max(0, this.lastPersistedRevision),
        };
      }

      const targetRevision = this.dirtyRevision;
      const { snapshot, fileViewStates } = this.buildSnapshotAndViewStates();
      const flushedRefs = new Map<string, LeafViewState>();
      for (const entry of fileViewStates) {
        const queued = this.pendingFileViewStates.get(entry.path);
        if (queued !== undefined) {
          flushedRefs.set(entry.path, queued);
        }
      }

      try {
        await queries
          .save_workspace_state({
            snapshot: snapshot as unknown as Parameters<
              typeof queries.save_workspace_state
            >[0]["snapshot"],
            file_view_states: fileViewStates,
            immediate,
          })
          .then(expectSuccess);
      } catch (reason) {
        return { status: "failed", revision: targetRevision, reason };
      }

      if (this.sessionEpoch !== startEpoch) {
        return {
          status: "failed",
          revision: targetRevision,
          reason: new Error("Session reset"),
        };
      }

      this.lastPersistedRevision = targetRevision;
      if (immediate) {
        this.lastImmediateVersion = targetImmediateVersion;
      }
      for (const [path, ref] of flushedRefs) {
        if (this.pendingFileViewStates.get(path) === ref) {
          this.pendingFileViewStates.delete(path);
        }
      }
    }
  }

  flush(options?: { immediate?: boolean }): Promise<FlushVerdict> {
    this.scheduler.cancel();
    if (options?.immediate) {
      this.immediateRequestedVersion += 1;
    }
    if (this.inFlight) {
      return this.inFlight;
    }
    const pending = this.writeNewest().finally(() => {
      this.inFlight = null;
    });
    this.inFlight = pending;
    return pending;
  }

  dispose(): void {
    this.scheduler.dispose();
  }
}

export const workspacePersistence = new WorkspacePersistence();

export function withHydrationLock<T>(fn: () => T): T {
  return workspacePersistence.runWhileHydrating(fn);
}

export function initWorkspaceSnapshot(snapshot?: WorkspaceSnapshot): void {
  workspacePersistence.init(snapshot);
}

export function triggerWorkspaceSave(
  debounceMs = DEFAULT_WORKSPACE_SAVE_DEBOUNCE_MS,
): void {
  workspacePersistence.schedule(debounceMs);
}

export async function flushWorkspaceSaveNow(options?: {
  immediate?: boolean;
}): Promise<FlushVerdict> {
  return workspacePersistence.flush(options);
}
