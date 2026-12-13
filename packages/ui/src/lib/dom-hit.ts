/**
 * Shield-aware DOM hit-testing.
 *
 * A pointer-driven drag can mount a full-viewport transparent shield (see
 * `TabDragGhost`) so sandboxed plugin iframes cannot capture the pointer
 * mid-drag. The shield is intentionally the topmost element under the cursor,
 * which means plain `document.elementFromPoint` reports the shield instead of
 * whatever the user is actually hovering.
 *
 * Every drop-target resolver must therefore skip shield elements, or the drop
 * silently resolves to nothing. Both the workspace tab-drop path
 * (`features/workspace/dnd/hitTest`) and the file-drop path
 * (`shared/file-dnd/drop`) read targets through here so the two can never
 * disagree about what is under the cursor.
 */
export const DRAG_SHIELD_SELECTOR = "[data-drag-shield]";

/** Every element under the point, topmost first, with drag shields removed. */
export function elementsAtPoint(x: number, y: number): Element[] {
  if (typeof document === "undefined") return [];
  const stack =
    typeof document.elementsFromPoint === "function"
      ? document.elementsFromPoint(x, y)
      : [];
  // jsdom (and any environment without layout) can answer `elementsFromPoint`
  // with an empty list while `elementFromPoint` is stubbed; fall back so the
  // two APIs never disagree about what is under the cursor.
  const source =
    stack.length > 0
      ? stack
      : ([document.elementFromPoint?.(x, y)].filter(Boolean) as Element[]);
  // Both DOM APIs return real Elements by spec, so an `instanceof` gate would
  // add nothing but reject test doubles. Filter on the only capability we use.
  return source.filter((item) => {
    if (!item) return false;
    const closest = (item as Element).closest;
    return (
      typeof closest !== "function" || !closest.call(item, DRAG_SHIELD_SELECTOR)
    );
  });
}

/** The topmost real element under the point, ignoring drag shields. */
export function elementAtPoint(x: number, y: number): Element | null {
  return elementsAtPoint(x, y)[0] ?? null;
}
