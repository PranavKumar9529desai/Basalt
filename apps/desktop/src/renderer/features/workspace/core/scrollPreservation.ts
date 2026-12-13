export interface ScrollOffset {
  top: number;
  left: number;
}

/** Scroll offsets keyed by element identity, so they follow a live DOM move. */
export type ScrollSnapshot = WeakMap<HTMLElement, ScrollOffset>;

function collect(root: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [root];
  root.querySelectorAll("*").forEach((node) => {
    if (node instanceof HTMLElement) out.push(node);
  });
  return out;
}

/** True when an element can actually scroll on at least one axis. */
export function isScrollableElement(el: HTMLElement): boolean {
  return (
    el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth
  );
}

/**
 * Snapshot the scroll offsets of the root and every descendant. Recording
 * every descendant (not only currently-scrollable ones) is deliberate:
 * reparenting can reset offsets on elements that later become scrollable,
 * and the walk is linear in the leaf's own DOM.
 */
export function snapshotScrollOffsets(root: HTMLElement): ScrollSnapshot {
  const snapshot: ScrollSnapshot = new WeakMap();
  for (const el of collect(root)) {
    snapshot.set(el, { top: el.scrollTop, left: el.scrollLeft });
  }
  return snapshot;
}

export function restoreScrollOffsets(
  root: HTMLElement,
  snapshot: ScrollSnapshot,
): void {
  for (const el of collect(root)) {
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
