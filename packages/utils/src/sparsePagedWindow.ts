/**
 * SparsePagedWindow stores fetched pages at their virtual indices.
 *
 * A page fetched at `offset` lands at slots `offset + i`. Slots between
 * loaded pages stay empty, and `totalCount` carries the full row count
 * from the latest page response.
 */
export class SparsePagedWindow<T> {
  totalCount = 0;

  private readonly byIndex = new Map<number, T>();

  /** Number of loaded slots. */
  get loadedCount(): number {
    return this.byIndex.size;
  }

  /**
   * Stores one page at slots `offset + i` and records `totalCount` when
   * the argument is present. Slots at or past `totalCount` are dropped,
   * and slots past a shrunken total are pruned.
   */
  setPage(offset: number, items: readonly T[], totalCount?: number): void {
    let bound: number | null = null;
    if (totalCount !== undefined) {
      this.totalCount = Math.max(0, Math.floor(totalCount));
      bound = this.totalCount;
      for (const index of this.byIndex.keys()) {
        if (index >= bound) this.byIndex.delete(index);
      }
    } else if (this.totalCount > 0) {
      bound = this.totalCount;
    }
    const base = Math.floor(offset);
    for (let i = 0; i < items.length; i++) {
      const index = base + i;
      if (index < 0) continue;
      if (bound !== null && index >= bound) continue;
      this.byIndex.set(index, items[i]!);
    }
  }

  get(index: number): T | undefined {
    return this.byIndex.get(index);
  }

  has(index: number): boolean {
    return this.byIndex.has(index);
  }

  /** First index in `[start, end]` without a loaded slot. */
  firstMissingIndex(start: number, end: number): number | undefined {
    const from = Math.max(0, Math.floor(start));
    const to = Math.floor(end);
    for (let index = from; index <= to; index++) {
      if (!this.byIndex.has(index)) return index;
    }
    return undefined;
  }

  /**
   * Materializes slots `0..highestLoaded` as an array. Unloaded slots
   * are holes in the array, and trailing empty slots past the highest
   * loaded index are trimmed. `totalCount` stays available separately.
   */
  toSparseArray(): Array<T | undefined> {
    if (this.byIndex.size === 0) return [];
    let highest = -1;
    for (const index of this.byIndex.keys()) {
      if (index > highest) highest = index;
    }
    const out: Array<T | undefined> = [];
    out.length = highest + 1;
    for (const [index, item] of this.byIndex) {
      out[index] = item;
    }
    return out;
  }

  /**
   * Materializes loaded slots in ascending virtual-index order without holes.
   * Useful for callers that iterate dense arrays (`for..of`, `.find()`).
   */
  toDenseArray(): T[] {
    if (this.byIndex.size === 0) return [];
    const keys = [...this.byIndex.keys()].sort((a, b) => a - b);
    return keys.map((index) => this.byIndex.get(index)!);
  }

  clear(): void {
    this.byIndex.clear();
    this.totalCount = 0;
  }
}
