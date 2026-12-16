export type GridNavKey =
  | "ArrowLeft"
  | "ArrowRight"
  | "ArrowUp"
  | "ArrowDown"
  | "Home"
  | "End"
  | "PageUp"
  | "PageDown";

const PAGE_STEP_ROWS = 4;

export function sparseIndexForPath(
  sparseItems: readonly ({ path: string } | undefined)[],
  path: string,
): number {
  return sparseItems.findIndex((entry) => entry?.path === path);
}

/**
 * Virtual index of `path` in a `totalCount`-sized index space, resolved
 * through the sparse window. Unloaded slots answer `undefined` from
 * `entryAt`, so the scan only matches resident entries and the cost is
 * bounded by the retained window when callers pass a resident-only scan.
 */
export function findVirtualIndexForPath(
  totalCount: number,
  entryAt: (index: number) => { path: string } | undefined,
  path: string,
): number {
  const total = Math.max(0, Math.floor(totalCount));
  for (let index = 0; index < total; index++) {
    if (entryAt(index)?.path === path) return index;
  }
  return -1;
}

/**
 * True when `next` is `previous` with only new paths appended (the page
 * appended while scrolling). FLIP animation is skipped for appends: no
 * existing card moves, so there is nothing to animate.
 */
export function isAppendOnlyOrder(
  previous: readonly string[],
  next: readonly string[],
): boolean {
  if (next.length <= previous.length) return false;
  for (let index = 0; index < previous.length; index++) {
    if (previous[index] !== next[index]) return false;
  }
  return true;
}

/**
 * Compute the next cursor index in a WAI-ARIA grid (`cols > 1`) or listbox (`cols === 1`).
 * Returns `null` when `count === 0` or `key` is not a navigation key.
 */
export function stepGridCursor(
  count: number,
  cols: number,
  currentIndex: number | null,
  key: string,
): number | null {
  if (count <= 0) return null;
  const safeCols = Math.max(1, cols);
  if (currentIndex === null || currentIndex < 0 || currentIndex >= count) {
    if (key === "End") return count - 1;
    if (
      key === "ArrowLeft" ||
      key === "ArrowRight" ||
      key === "ArrowUp" ||
      key === "ArrowDown" ||
      key === "Home" ||
      key === "PageUp" ||
      key === "PageDown"
    ) {
      return 0;
    }
    return null;
  }

  const rowStart = Math.floor(currentIndex / safeCols) * safeCols;
  const rowEnd = Math.min(count - 1, rowStart + safeCols - 1);

  switch (key) {
    case "ArrowRight":
      return safeCols > 1 ? Math.min(rowEnd, currentIndex + 1) : null;
    case "ArrowLeft":
      return safeCols > 1 ? Math.max(rowStart, currentIndex - 1) : null;
    case "ArrowDown":
      return currentIndex + safeCols < count
        ? currentIndex + safeCols
        : currentIndex;
    case "ArrowUp":
      return currentIndex >= safeCols ? currentIndex - safeCols : currentIndex;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "PageDown":
      return Math.min(count - 1, currentIndex + safeCols * PAGE_STEP_ROWS);
    case "PageUp":
      return Math.max(0, currentIndex - safeCols * PAGE_STEP_ROWS);
    default:
      return null;
  }
}
