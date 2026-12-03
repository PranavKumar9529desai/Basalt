const CARD_CONTROL_SELECTOR = [
  'button:not([data-card-surface="true"])',
  "a",
  "input",
  "textarea",
  "select",
  "[contenteditable='true']",
  '[role="button"]:not([data-card-surface="true"])',
  "[data-card-no-drag]",
].join(", ");

/** Parse the current CSS 2D translation (in px) from a computed transform string. */
export function parseTransformTranslate(transform: string): { tx: number; ty: number } {
  if (!transform || transform === "none") return { tx: 0, ty: 0 };
  const match = /^(matrix|matrix3d)\(([^)]+)\)$/.exec(transform);
  if (!match) return { tx: 0, ty: 0 };
  const parts = match[2].split(",").map((value) => Number.parseFloat(value.trim()));
  const [xi, yi] = match[1] === "matrix" ? [4, 5] : [12, 13];
  const tx = parts[xi];
  const ty = parts[yi];
  return Number.isFinite(tx) && Number.isFinite(ty) ? { tx, ty } : { tx: 0, ty: 0 };
}

/** Return true when `target` is an interactive control inside `cardRoot` rather than the card surface. */
export function isCardControlTarget(target: EventTarget | null, cardRoot: HTMLElement): boolean {
  if (!(target instanceof Element)) return false;
  const control = target.closest(CARD_CONTROL_SELECTOR);
  return control !== null && control !== cardRoot && cardRoot.contains(control);
}

/** Hit-test the settled grid card slot under `(clientX, clientY)`, compensating for active FLIP transforms. */
export function hitTestGridCard(
  container: HTMLElement | null,
  sourcePath: string,
  clientX: number,
  clientY: number,
  eventTarget: EventTarget | null,
): string | null {
  if (!container) return null;

  for (const card of container.querySelectorAll<HTMLElement>("[data-grid-card-key]")) {
    const key = card.dataset.gridCardKey;
    if (!key || key === sourcePath) continue;
    const rect = card.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    // Subtract active FLIP transforms so hit-testing tracks settled slots.
    const { tx, ty } = parseTransformTranslate(window.getComputedStyle(card).transform);
    if (
      clientX >= rect.left - tx &&
      clientX <= rect.right - tx &&
      clientY >= rect.top - ty &&
      clientY <= rect.bottom - ty
    ) {
      return key;
    }
  }

  if (eventTarget instanceof Element) {
    const targetKey = eventTarget.closest<HTMLElement>("[data-grid-card-key]")?.dataset.gridCardKey;
    if (targetKey && targetKey !== sourcePath) return targetKey;
  }

  const pointKey =
    typeof document.elementFromPoint === "function"
      ? document
          .elementFromPoint(clientX, clientY)
          ?.closest<HTMLElement>("[data-grid-card-key]")?.dataset.gridCardKey
      : undefined;
  return pointKey && pointKey !== sourcePath ? pointKey : null;
}

/** Move `sourcePath` to the current index of `targetPath`, preserving all other entries. */
export function reorderPaths(
  paths: readonly string[],
  sourcePath: string,
  targetPath: string,
): string[] {
  const fromIndex = paths.indexOf(sourcePath);
  const toIndex = paths.indexOf(targetPath);
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return paths as string[];
  const next = paths.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/** Return true when two path lists have identical length and element order. */
export function samePathOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((path, index) => path === b[index]);
}

/** Order `items` to match `orderedPaths`, appending any items absent from `orderedPaths`. */
export function orderItemsByPaths<T extends { path: string }>(
  items: readonly T[],
  orderedPaths: readonly string[],
  itemsByPath?: ReadonlyMap<string, T>,
): T[] {
  const lookup = itemsByPath ?? new Map(items.map((item) => [item.path, item]));
  const seen = new Set<string>();
  const next: T[] = [];
  for (const path of orderedPaths) {
    const item = lookup.get(path);
    if (item && !seen.has(path)) {
      seen.add(path);
      next.push(item);
    }
  }
  for (const item of items) {
    if (!seen.has(item.path)) next.push(item);
  }
  return next;
}

const DRAG_THRESHOLD_PX = 6;

/** Minimal item shape required for grid drag sessions. */
export interface GridDragItem {
  path: string;
  is_folder?: boolean;
}

/** Snapshot of an active pointer drag over the card grid. */
export interface ActiveGridDrag {
  sourcePath: string;
  isFolder: boolean;
  currentX: number;
  currentY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  dropTargetPath: string | null;
  liveOrder: string[];
}

/** Mutable drag session state before and during an active pointer drag. */
export interface PendingDragSession extends Omit<ActiveGridDrag, "currentX" | "currentY"> {
  startX: number;
  startY: number;
  active: boolean;
}

/** Initialize a pending drag session from the pointer-down geometry. */
export function createPendingDragSession(
  item: GridDragItem,
  clientX: number,
  clientY: number,
  cardRect: DOMRect,
  fallbackWidth: number,
  fallbackHeight: number,
  baseOrder: string[],
): PendingDragSession {
  const hasCardRect = cardRect.width > 0 && cardRect.height > 0;
  return {
    sourcePath: item.path,
    isFolder: Boolean(item.is_folder),
    startX: clientX,
    startY: clientY,
    offsetX: hasCardRect ? clientX - cardRect.left : clientX,
    offsetY: hasCardRect ? clientY - cardRect.top : clientY,
    width: hasCardRect ? cardRect.width : fallbackWidth,
    height: hasCardRect ? cardRect.height : fallbackHeight,
    active: false,
    dropTargetPath: null,
    liveOrder: baseOrder,
  };
}

/**
 * Advance a drag session on pointermove and return the updated active snapshot,
 * or `null` if the pointer has not crossed the activation threshold yet.
 */
export function advanceDragSession<T extends GridDragItem>(
  session: PendingDragSession,
  moveEvent: PointerEvent,
  gridContainer: HTMLElement | null,
  itemsByPath: ReadonlyMap<string, T>,
  allowReorder: boolean,
  canMoveToFolder: boolean,
): ActiveGridDrag | null {
  if (!session.active) {
    const dx = moveEvent.clientX - session.startX;
    const dy = moveEvent.clientY - session.startY;
    if (dx * dx + dy * dy <= DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) return null;
    session.active = true;
  }

  const hoveredKey = hitTestGridCard(
    gridContainer,
    session.sourcePath,
    moveEvent.clientX,
    moveEvent.clientY,
    moveEvent.target,
  );
  const hoveredItem = hoveredKey ? itemsByPath.get(hoveredKey) : undefined;

  if (!session.isFolder && hoveredItem?.is_folder && canMoveToFolder) {
    session.dropTargetPath = hoveredItem.path;
  } else {
    session.dropTargetPath = null;
    if (allowReorder && hoveredItem) {
      session.liveOrder = reorderPaths(session.liveOrder, session.sourcePath, hoveredItem.path);
    }
  }

  return {
    sourcePath: session.sourcePath,
    isFolder: session.isFolder,
    currentX: moveEvent.clientX,
    currentY: moveEvent.clientY,
    offsetX: session.offsetX,
    offsetY: session.offsetY,
    width: session.width,
    height: session.height,
    dropTargetPath: session.dropTargetPath,
    liveOrder: session.liveOrder,
  };
}
