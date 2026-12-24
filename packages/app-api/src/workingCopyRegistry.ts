import type { IDisposable } from "@workspace/utils/pure";

/**
 * A WorkingCopy represents any open document surface in the workspace
 * (Markdown, Canvas, Kanban, Drawing, Calendar) that holds live in-memory state
 * and can be queried for dirty status or discarded on fixture teardown.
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
  /** Persists unsaved in-memory edits (editor tabs still drain here). */
  flush(): Promise<void>;
  /** Drops unsaved edits without writing them. Implemented by debounced
   *  working copies so a deleted benchmark fixture cannot take a phantom save. */
  discard?(): void;
}

/**
 * WorkingCopyRegistry tracks open document surfaces for fixture teardown
 * (`discardPath`) and dirty queries. The flush barrier now belongs to
 * `DocumentAuthority`, which owns every open document's dirty state.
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
