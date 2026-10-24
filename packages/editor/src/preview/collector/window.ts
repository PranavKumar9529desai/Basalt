/**
 * Live Preview — windowed syntax-tree traversal.
 *
 * The decoration engine is viewport-scoped: it only ever reads the nodes that
 * intersect a window `[from, to]` (viewport + overscan + selection). A plain
 * `tree.iterate({from, to})` is NOT windowed — it still walks every sibling in
 * the document and only gates `enter` (`@lezer/common` `Tree.iterate`), so a
 * keystroke on a 500 KB note would stay O(document) while looking correct.
 *
 * `iterateWindow` starts at the first top-level node that ends after `from`
 * (`TreeCursor.childAfter`) and walks siblings/children forward, refusing to
 * descend into nodes that end at/before the window and stopping as soon as a
 * node starts after it. Nodes that start before the window but overlap it are
 * entered whole — a block widget's span must never be clipped.
 */
import type { Tree, TreeCursor } from "@lezer/common";

export interface PreviewWindow {
  from: number;
  to: number;
}

/** Clamp a window to `[0, docLength]` and normalise an empty/invalid range. */
export function clampWindow(
  docLength: number,
  window: PreviewWindow,
): PreviewWindow {
  const from = Math.max(0, Math.min(window.from, docLength));
  const to = Math.max(from, Math.min(window.to, docLength));
  return { from, to };
}

/**
 * Pre-order walk of every node intersecting `[from, to]`.
 *
 * `enter` receives the live `TreeCursor` (a `SyntaxNodeRef`); return `false`
 * to skip a node's children. The root `Document` node is never passed to
 * `enter` — the walk starts at the first top-level block that overlaps.
 */
export function iterateWindow(
  tree: Tree,
  from: number,
  to: number,
  enter: (node: TreeCursor) => boolean | void,
): void {
  if (tree.length === 0 || to <= from) return;
  const cursor = tree.cursor();
  // First top-level child that ends after the window start. When `from` sits
  // inside a block, this is that block; when it sits in a gap, this is the
  // next block. Children that end exactly at `from` cannot overlap.
  if (!cursor.childAfter(from)) return;

  for (;;) {
    if (cursor.from > to) return;
    // A node that ends at/before the window cannot contribute; skip its
    // subtree (all descendants share its range) and advance.
    if (cursor.to > from) {
      const descend = enter(cursor);
      if (descend !== false && cursor.firstChild()) {
        // Skip leading children that end before the window.
        while (cursor.to <= from && cursor.nextSibling()) {
          /* advance to the first child that can overlap */
        }
        if (cursor.to <= from) {
          // No child overlaps: climb back out to the parent and continue
          // with its siblings.
          if (!cursor.parent()) return;
          while (!cursor.nextSibling()) {
            if (!cursor.parent()) return;
          }
          continue;
        }
        continue;
      }
    }

    // No descent (or no children): next sibling, climbing as needed.
    while (!cursor.nextSibling()) {
      if (!cursor.parent()) return;
    }
  }
}
