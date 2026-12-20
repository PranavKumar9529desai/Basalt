/**
 * Targeted scroll preservation for drag-move reparenting. Captures only the
 * containers that scroll inside a leaf, so a move is O(scroll containers), not
 * O(descendants).
 */

export interface ScrollOffset {
  top: number;
  left: number;
}

/** Scroll offsets keyed by element identity, so they follow a live DOM move. */
export type ScrollSnapshot = WeakMap<HTMLElement, ScrollOffset>;

const SCROLL_CONTAINER_SELECTOR =
  ".view-content, .cm-scroller, [data-scroll-preserve]";

function collectScrollRoots(root: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [root];
  root
    .querySelectorAll<HTMLElement>(SCROLL_CONTAINER_SELECTOR)
    .forEach((node) => out.push(node));
  return out;
}

/** True when an element can actually scroll on at least one axis. */
export function isScrollableElement(el: HTMLElement): boolean {
  return (
    el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth
  );
}

/**
 * Snapshot the scroll offsets of the root plus the containers that scroll
 * inside a leaf: `.view-content` panes, CodeMirror scrollers, and elements
 * opting in with `data-scroll-preserve`.
 */
export function snapshotScrollOffsets(root: HTMLElement): ScrollSnapshot {
  const snapshot: ScrollSnapshot = new WeakMap();
  for (const el of collectScrollRoots(root)) {
    snapshot.set(el, { top: el.scrollTop, left: el.scrollLeft });
  }
  return snapshot;
}

export function restoreScrollOffsets(
  root: HTMLElement,
  snapshot: ScrollSnapshot,
): void {
  for (const el of collectScrollRoots(root)) {
    const offset = snapshot.get(el);
    if (!offset) continue;
    if (el.scrollTop !== offset.top) el.scrollTop = offset.top;
    if (el.scrollLeft !== offset.left) el.scrollLeft = offset.left;
  }
}

/** Run `fn` (typically `appendChild` moves) with scroll restored afterwards. */
export function withScrollPreservation<T>(root: HTMLElement, fn: () => T): T {
  const snapshot = snapshotScrollOffsets(root);
  const result = fn();
  restoreScrollOffsets(root, snapshot);
  return result;
}
