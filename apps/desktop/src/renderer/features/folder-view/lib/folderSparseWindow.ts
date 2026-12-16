import { SparsePagedWindow } from "@workspace/utils";

/**
 * Folder entries held by the sparse window. The path is the identity the
 * cursor, selection, and manual-order code resolve virtual indices by.
 */
export interface FolderSparseEntry {
  path: string;
}

/**
 * Page-aligned sparse window for one folder, wrapping the shared
 * {@link SparsePagedWindow} with viewport eviction.
 *
 * Pages are fetched at page-aligned offsets; the wrapper remembers which
 * pages are resident so `evictOutsideViewport` can drop every page outside
 * a band around the visible range. Eviction rebuilds the underlying window
 * from the retained slots (the shared window exposes no per-slot delete),
 * which keeps the resident entry count bounded no matter how far the user
 * scrolls a large folder — slots outside the band are refetched on demand
 * by the next `ensureRange` that covers them.
 */
export class FolderSparseWindow<T extends FolderSparseEntry> {
  private readonly inner = new SparsePagedWindow<T>();
  private readonly pages = new Set<number>();

  constructor(private readonly pageSize: number) {}

  get totalCount(): number {
    return this.inner.totalCount;
  }

  get loadedCount(): number {
    return this.inner.loadedCount;
  }

  setPage(offset: number, items: readonly T[], totalCount?: number): void {
    this.inner.setPage(offset, items, totalCount);
    if (items.length === 0) return;
    const firstPage =
      Math.floor(Math.floor(offset) / this.pageSize) * this.pageSize;
    const lastPage =
      Math.floor((Math.floor(offset) + items.length - 1) / this.pageSize) *
      this.pageSize;
    for (let page = firstPage; page <= lastPage; page += this.pageSize) {
      this.pages.add(page);
    }
  }

  get(index: number): T | undefined {
    return this.inner.get(index);
  }

  has(index: number): boolean {
    return this.inner.has(index);
  }

  missingRanges(from: number, to: number): Array<[number, number]> {
    return this.inner.missingRanges(from, to);
  }

  isRangeLoaded(start: number, end: number): boolean {
    return this.inner.isRangeLoaded(start, end);
  }

  firstMissingIndex(start: number, end: number): number | undefined {
    return this.inner.firstMissingIndex(start, end);
  }

  toSparseArray(): Array<T | undefined> {
    return this.inner.toSparseArray();
  }

  toDenseArray(): T[] {
    return this.inner.toDenseArray();
  }

  clear(): void {
    this.inner.clear();
    this.pages.clear();
  }

  /** Resident page offsets in ascending order. */
  loadedPageOffsets(): number[] {
    return [...this.pages].sort((a, b) => a - b);
  }

  /**
   * Virtual index of `path` among resident slots, or -1 when the entry is
   * not currently loaded (evicted or not yet fetched). Scans only resident
   * pages, so the cost stays bounded by the retained entry count.
   */
  indexForPath(path: string): number {
    for (const page of this.loadedPageOffsets()) {
      for (let slot = 0; slot < this.pageSize; slot++) {
        const index = page + slot;
        if (this.inner.get(index)?.path === path) return index;
      }
    }
    return -1;
  }

  /**
   * Drops every resident page outside `[start, end]` expanded by
   * `retainPages` pages on each side. Returns the number of entries
   * dropped. `totalCount` is preserved so virtual indices stay valid for
   * ranges that are no longer resident.
   */
  evictOutsideViewport(
    start: number,
    end: number,
    retainPages: number,
  ): number {
    if (this.pages.size === 0) return 0;
    const total = this.inner.totalCount;
    const keepFrom =
      Math.floor(
        Math.max(0, Math.floor(start) - retainPages * this.pageSize) /
          this.pageSize,
      ) * this.pageSize;
    const keepTo = Math.floor(end) + retainPages * this.pageSize;
    const retainedPages = this.loadedPageOffsets().filter(
      (page) => page + this.pageSize - 1 >= keepFrom && page <= keepTo,
    );
    if (retainedPages.length === this.pages.size) return 0;

    const loadedBefore = this.inner.loadedCount;
    const runs: Array<{ start: number; items: T[] }> = [];
    for (const page of retainedPages) {
      let runStart: number | null = null;
      let runItems: T[] = [];
      for (let slot = 0; slot < this.pageSize; slot++) {
        const index = page + slot;
        const entry = this.inner.get(index);
        if (entry) {
          if (runStart === null) runStart = index;
          runItems.push(entry);
        } else if (runStart !== null) {
          runs.push({ start: runStart, items: runItems });
          runStart = null;
          runItems = [];
        }
      }
      if (runStart !== null) runs.push({ start: runStart, items: runItems });
    }

    this.inner.clear();
    this.pages.clear();
    if (total > 0) this.inner.setPage(0, [], total);
    for (const run of runs) {
      this.inner.setPage(run.start, run.items, total > 0 ? total : undefined);
      const firstPage = Math.floor(run.start / this.pageSize) * this.pageSize;
      const lastPage =
        Math.floor((run.start + run.items.length - 1) / this.pageSize) *
        this.pageSize;
      for (let page = firstPage; page <= lastPage; page += this.pageSize) {
        this.pages.add(page);
      }
    }
    return loadedBefore - this.inner.loadedCount;
  }
}
