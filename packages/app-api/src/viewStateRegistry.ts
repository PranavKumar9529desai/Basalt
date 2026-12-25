import { isFolderUri, movedPath, type IDisposable } from "@workspace/utils/pure";

/**
 * A ViewStateProvider supplies the live ephemeral presentation state
 * (scroll position, zoom, pan, column scroll, selection) of an active leaf.
 *
 * Implements the Passive Harvest pattern:
 * Active views register a provider instead of emitting store actions per frame.
 * Instead, they register a provider here that is queried on demand during:
 * - Tab deactivation / switch
 * - Leaf close / unmount
 * - Window close / quit flush / vault switch
 * - Explicit workspace snapshot save
 */
export interface ViewStateProvider {
  getViewState(): unknown;
}

export interface SerializedFileViewState {
  path: string;
  state: string;
}

function isPersistableFilePath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    path.length > 0 &&
    !path.startsWith("view://") &&
    !isFolderUri(path)
  );
}

export class ViewStateRegistry {
  private _providers = new Map<string, ViewStateProvider>();
  private _pendingFileStates = new Map<string, unknown>();

  get size(): number {
    return this._providers.size;
  }

  get pendingSize(): number {
    return this._pendingFileStates.size;
  }

  register(tabId: string, provider: ViewStateProvider): IDisposable {
    this._providers.set(tabId, provider);
    return {
      dispose: () => {
        if (this._providers.get(tabId) === provider) {
          this._providers.delete(tabId);
        }
      },
    };
  }

  unregister(tabId: string): void {
    this._providers.delete(tabId);
  }

  harvest(tabId: string): unknown | undefined {
    return this._providers.get(tabId)?.getViewState();
  }

  /**
   * Harvest one leaf's live state and stash it under its persistable file path
   * for the next WorkspaceDb flush. Called before a leaf closes, unmounts, or
   * switches documents so the view state survives teardown.
   */
  harvestToPath(tabId: string, path: string): unknown | undefined {
    if (!isPersistableFilePath(path)) return undefined;
    const provider = this._providers.get(tabId);
    if (!provider) return undefined;
    try {
      const state = provider.getViewState();
      if (state !== undefined && state !== null && typeof state === "object") {
        this._pendingFileStates.set(path, state);
        return state;
      }
    } catch (err) {
      console.error(`[viewStateRegistry] Failed to harvest view state for ${tabId}:`, err);
    }
    return undefined;
  }

  /** Record a captured state object under its persistable file path. */
  recordFileState(path: string, state: unknown): void {
    if (!isPersistableFilePath(path)) return;
    if (!state || typeof state !== "object") return;
    this._pendingFileStates.set(path, state);
  }

  /** Read a pending per-file view state without draining it. */
  getPendingFileState(path: string): unknown | undefined {
    return this._pendingFileStates.get(path);
  }

  /** Move pending per-file view states across a file or folder rename. */
  rekey(from: string, to: string): void {
    if (!from || !to || from === to) return;
    const moves = [{ from, to }];
    const updates: Array<[string, string, unknown]> = [];
    for (const [path, state] of this._pendingFileStates) {
      const next = movedPath(path, moves);
      if (next && next !== path) {
        updates.push([path, next, state]);
      }
    }
    for (const [oldPath] of updates) {
      this._pendingFileStates.delete(oldPath);
    }
    for (const [, nextPath, state] of updates) {
      if (isPersistableFilePath(nextPath)) {
        this._pendingFileStates.set(nextPath, state);
      }
    }
  }

  /**
   * Drain all pending per-file view states serialized for WorkspaceDb and
   * clear the pending buffer.
   */
  drainPendingFileStates(): SerializedFileViewState[] {
    const rows: SerializedFileViewState[] = [];
    for (const [path, state] of this._pendingFileStates) {
      rows.push({ path, state: JSON.stringify(state) });
    }
    this._pendingFileStates.clear();
    return rows;
  }

  harvestAll(): Record<string, unknown> {
    const states: Record<string, unknown> = {};
    for (const [id, provider] of this._providers) {
      try {
        const state = provider.getViewState();
        if (state !== undefined && state !== null) {
          states[id] = state;
        }
      } catch (err) {
        console.error(`[viewStateRegistry] Failed to harvest view state for ${id}:`, err);
      }
    }
    return states;
  }

  clear(): void {
    this._providers.clear();
    this._pendingFileStates.clear();
  }
}
