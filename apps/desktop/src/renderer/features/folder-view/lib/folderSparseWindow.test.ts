import { describe, expect, it } from "vitest";
import { FolderSparseWindow } from "./folderSparseWindow";

const PAGE_SIZE = 4;

function entry(index: number): { path: string } {
  return { path: `entry-${index}.md` };
}

function page(offset: number, count: number): { path: string }[] {
  return Array.from({ length: count }, (_, i) => entry(offset + i));
}

function makeWindow(total = 100): FolderSparseWindow<{ path: string }> {
  const window = new FolderSparseWindow<{ path: string }>(PAGE_SIZE);
  window.setPage(0, page(0, PAGE_SIZE), total);
  window.setPage(40, page(40, PAGE_SIZE), total);
  window.setPage(80, page(80, PAGE_SIZE), total);
  return window;
}

describe("FolderSparseWindow", () => {
  it("stores pages at their virtual indices and tracks resident pages", () => {
    const window = makeWindow();

    expect(window.totalCount).toBe(100);
    expect(window.loadedCount).toBe(12);
    expect(window.get(41)?.path).toBe("entry-41.md");
    expect(window.get(4)).toBeUndefined();
    expect(window.loadedPageOffsets()).toEqual([0, 40, 80]);
    expect(window.missingRanges(0, 7)).toEqual([[4, 7]]);
    expect(window.firstMissingIndex(0, 3)).toBeUndefined();
    expect(window.firstMissingIndex(0, 7)).toBe(4);
  });

  it("resolves a resident path to its virtual index and misses evicted paths", () => {
    const window = makeWindow();

    expect(window.indexForPath("entry-42.md")).toBe(42);
    expect(window.indexForPath("entry-9.md")).toBe(-1);
  });

  it("evicts pages outside the retained band around the viewport", () => {
    const window = makeWindow();

    const dropped = window.evictOutsideViewport(40, 43, 1);

    expect(dropped).toBe(8);
    expect(window.loadedCount).toBe(4);
    expect(window.loadedPageOffsets()).toEqual([40]);
    expect(window.get(40)?.path).toBe("entry-40.md");
    expect(window.get(0)).toBeUndefined();
    expect(window.get(80)).toBeUndefined();
    // The full virtual count survives eviction so indices stay meaningful.
    expect(window.totalCount).toBe(100);
    expect(window.missingRanges(0, 3)).toEqual([[0, 3]]);
    expect(window.indexForPath("entry-0.md")).toBe(-1);
    expect(window.indexForPath("entry-41.md")).toBe(41);
  });

  it("keeps neighbouring pages within the retained band", () => {
    const window = makeWindow();

    // A band of 10 pages spans the whole 100-slot folder from 40..43.
    const dropped = window.evictOutsideViewport(40, 43, 10);

    expect(dropped).toBe(0);
    expect(window.loadedPageOffsets()).toEqual([0, 40, 80]);
  });

  it("restores totalCount when every page is evicted", () => {
    const window = makeWindow();

    window.evictOutsideViewport(96, 99, 0);

    expect(window.loadedCount).toBe(0);
    expect(window.totalCount).toBe(100);
    expect(window.loadedPageOffsets()).toEqual([]);
  });

  it("preserves holes inside a retained page across eviction", () => {
    const window = new FolderSparseWindow<{ path: string }>(PAGE_SIZE);
    window.setPage(0, page(0, 2), 100);
    window.setPage(40, page(40, PAGE_SIZE), 100);

    window.evictOutsideViewport(0, 1, 0);

    expect(window.get(0)?.path).toBe("entry-0.md");
    expect(window.get(1)?.path).toBe("entry-1.md");
    expect(window.get(2)).toBeUndefined();
    expect(window.loadedCount).toBe(2);
  });

  it("bounds resident entries while scrolling a 25k folder", () => {
    const total = 25000;
    const window = new FolderSparseWindow<{ path: string }>(120);
    const fetchPage = (offset: number) => {
      const count = Math.min(120, total - offset);
      window.setPage(offset, page(offset, count), total);
    };

    fetchPage(0);
    let maxResident = window.loadedCount;
    for (let viewport = 2000; viewport < total; viewport += 2000) {
      fetchPage(Math.floor(viewport / 120) * 120);
      window.evictOutsideViewport(viewport, viewport + 119, 2);
      maxResident = Math.max(maxResident, window.loadedCount);
      expect(window.loadedCount).toBeLessThanOrEqual(5 * 120);
      expect(window.get(Math.floor(viewport / 120) * 120)).toBeDefined();
    }

    expect(maxResident).toBeLessThanOrEqual(600);
    expect(window.totalCount).toBe(total);
  });
});
