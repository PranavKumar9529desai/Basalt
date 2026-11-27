import type { IDisposable } from "@workspace/ui";

/**
 * A WorkingCopy represents any open document surface in the workspace
 * (Markdown, Canvas, Kanban, Drawing, Calendar) that holds live in-memory state
 * and can be queried for dirty status and explicitly flushed to disk.
 *
 * Adapted from VS Code's `IWorkingCopy` architecture.
 */
export interface WorkingCopy {
  /** Unique identifier of the working copy (typically tab.id). */
  readonly id: string;
  /** Vault path of the document. */
  readonly path: string;
  /** Returns true if the working copy has unsaved in-memory edits. */
  isDirty(): boolean;
  /** Immediately persists unsaved in-memory edits to disk. */
  flush(): Promise<void>;
  /** Drops unsaved edits without writing them. Implemented by debounced
   *  working copies so a deleted benchmark fixture cannot take a phantom save. */
  discard?(): void;
}

/**
 * WorkingCopyRegistry coordinates the lifecycle and atomic flush barrier
 * across all document types.
 *
 * Solves the data-loss-on-quit bug:
 * When the window closes (`app://request-close`), `flushBeforeQuit` awaits
 * `workingCopyRegistry.flushAllDirty()`, guaranteeing that pending debounced
 * edits in Canvas, Drawing, Kanban, and Calendar are completely written to disk
 * before the webview process terminates.
 */
export class WorkingCopyRegistry {
  private _copies = new Map<string, WorkingCopy>();

  get size(): number {
    return this._copies.size;
  }

  /**
   * Registers a working copy. Returns an IDisposable that unregisters it.
   */
  register(copy: WorkingCopy): IDisposable {
    this._copies.set(copy.id, copy);
    return {
      dispose: () => {
        if (this._copies.get(copy.id) === copy) {
          this._copies.delete(copy.id);
        }
      },
    };
  }

  /**
   * Unregisters a working copy by id.
   */
  unregister(id: string): void {
    this._copies.delete(id);
  }

  /**
   * Returns true if any registered working copy (or matching a specific path) is dirty.
   */
  isDirty(path?: string): boolean {
    for (const copy of this._copies.values()) {
      if (!path || copy.path === path) {
        if (copy.isDirty()) return true;
      }
    }
    return false;
  }

  /**
   * Flushes all currently dirty working copies concurrently and returns paths
   * still dirty afterwards. Promise.allSettled keeps one failed write from
   * preventing the others; the caller decides whether it is safe to close.
   */
  async flushAllDirty(): Promise<string[]> {
    const dirty = Array.from(this._copies.values()).filter((c) => c.isDirty());
    if (dirty.length === 0) return [];

    const results = await Promise.allSettled(dirty.map((c) => c.flush()));
    const failed = new Set<string>();
    results.forEach((res, index) => {
      if (res.status === "rejected") {
        const copy = dirty[index];
        if (copy) failed.add(copy.path);
        console.error(
          "[WorkingCopyRegistry] Failed to flush working copy:",
          res.reason,
        );
      }
    });
    for (const copy of dirty) {
      if (copy.isDirty()) failed.add(copy.path);
    }
    return [...failed];
  }

  /**
   * Flushes a specific working copy by path if dirty.
   */
  async flushPath(path: string): Promise<void> {
    const matching = Array.from(this._copies.values()).filter(
      (c) => c.path === path && c.isDirty(),
    );
    if (matching.length === 0) return;

    await Promise.allSettled(matching.map((c) => c.flush()));
  }

  /**
   * Discards one working copy by id without writing it. Returns false when the
   * id is unknown. Copies without a discard seam keep their edits.
   */
  discard(id: string): boolean {
    const copy = this._copies.get(id);
    if (!copy) return false;
    copy.discard?.();
    return true;
  }

  /**
   * Discards every working copy naming a path, used when a benchmark fixture
   * is deleted. Returns the number of copies addressed.
   */
  discardPath(path: string): number {
    let count = 0;
    for (const copy of this._copies.values()) {
      if (copy.path !== path) continue;
      copy.discard?.();
      count += 1;
    }
    return count;
  }

  /**
   * Clears all registered working copies (test hook).
   */
  clear(): void {
    this._copies.clear();
  }
}

export const workingCopyRegistry = new WorkingCopyRegistry();
