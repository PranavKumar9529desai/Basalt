import { DisposableStore, normalizePath } from "@workspace/utils";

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

const FOLDER_INNER_ZONE_RATIO = 0.6;

/** Settled card geometry captured at drag start, before live displacement moves slots. */
export interface GridCardSnapshot {
  path: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Axis the folder inner zone spans: cards use both axes, list rows only height. */
export type FolderDropZoneAxis = "both" | "vertical";

/** Card under the pointer with the folder drop-zone verdict for that point. */
export interface GridCardHit {
  path: string;
  inFolderZone: boolean;
}

/** Snapshot every rendered card slot, compensating for active FLIP transforms. */
export function snapshotGridCards(container: HTMLElement | null): GridCardSnapshot[] {
  if (!container) return [];
  const cards: GridCardSnapshot[] = [];
  for (const card of container.querySelectorAll<HTMLElement>("[data-grid-card-key]")) {
    const path = card.dataset.gridCardKey;
    if (!path) continue;
    const rect = card.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const { tx, ty } = parseTransformTranslate(window.getComputedStyle(card).transform);
    cards.push({
      path,
      left: rect.left - tx,
      top: rect.top - ty,
      width: rect.width,
      height: rect.height,
    });
  }
  return cards;
}

function inFolderInnerZone(
  card: GridCardSnapshot,
  clientX: number,
  clientY: number,
  axis: FolderDropZoneAxis,
): boolean {
  const insetX = axis === "vertical" ? 0 : (card.width * (1 - FOLDER_INNER_ZONE_RATIO)) / 2;
  const insetY = (card.height * (1 - FOLDER_INNER_ZONE_RATIO)) / 2;
  return (
    clientX >= card.left + insetX &&
    clientX <= card.left + card.width - insetX &&
    clientY >= card.top + insetY &&
    clientY <= card.top + card.height - insetY
  );
}

/** Hit-test the snapshot slot under the pointer. */
export function hitTestGridCard(
  cards: readonly GridCardSnapshot[],
  clientX: number,
  clientY: number,
  axis: FolderDropZoneAxis = "both",
): GridCardHit | null {
  for (const card of cards) {
    if (
      clientX >= card.left &&
      clientX <= card.left + card.width &&
      clientY >= card.top &&
      clientY <= card.top + card.height
    ) {
      return {
        path: card.path,
        inFolderZone: inFolderInnerZone(card, clientX, clientY, axis),
      };
    }
  }
  return null;
}

function distanceSquaredToCard(card: GridCardSnapshot, clientX: number, clientY: number): number {
  const dx = Math.max(card.left - clientX, 0, clientX - (card.left + card.width));
  const dy = Math.max(card.top - clientY, 0, clientY - (card.top + card.height));
  return dx * dx + dy * dy;
}

/** Nearest card slot that the source can be reordered past, used for gaps. */
export function nearestGridCardPath(
  cards: readonly GridCardSnapshot[],
  sourcePath: string,
  clientX: number,
  clientY: number,
): string | null {
  let nearest: string | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const card of cards) {
    if (card.path === sourcePath) continue;
    const distance = distanceSquaredToCard(card, clientX, clientY);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = card.path;
    }
  }
  return nearest;
}

/** Reject moving a folder into itself or one of its descendants. */
export function canMovePathIntoFolder(
  sourcePath: string,
  targetFolderPath: string,
  sourceIsFolder: boolean,
): boolean {
  if (!targetFolderPath) return false;
  if (!sourceIsFolder) return true;
  const source = normalizePath(sourcePath);
  const target = normalizePath(targetFolderPath);
  if (!source || source === target) return false;
  return !target.startsWith(`${source}/`);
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

export function reorderSelectedPaths(
  paths: readonly string[],
  selectedPaths: readonly string[],
  targetPath: string,
): string[] {
  const selected = new Set(selectedPaths);
  if (selected.has(targetPath)) return paths as string[];
  const moving = paths.filter((path) => selected.has(path));
  const next = paths.filter((path) => !selected.has(path));
  const insertion = next.indexOf(targetPath);
  if (insertion < 0 || moving.length === 0) return paths as string[];
  next.splice(insertion, 0, ...moving);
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
  startOrder: string[];
  active: boolean;
  cards: readonly GridCardSnapshot[];
  movingPaths: string[];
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
  cards: readonly GridCardSnapshot[],
  movingPaths: string[] = [item.path],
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
    startOrder: baseOrder,
    liveOrder: baseOrder,
    cards,
    movingPaths,
  };
}

function activeDragSnapshot(
  session: PendingDragSession,
  clientX: number,
  clientY: number,
): ActiveGridDrag {
  return {
    sourcePath: session.sourcePath,
    isFolder: session.isFolder,
    currentX: clientX,
    currentY: clientY,
    offsetX: session.offsetX,
    offsetY: session.offsetY,
    width: session.width,
    height: session.height,
    dropTargetPath: session.dropTargetPath,
    liveOrder: session.liveOrder,
  };
}

/**
 * Advance a drag session on pointermove and return the updated active snapshot,
 * or `null` if the pointer has not crossed the activation threshold yet.
 */
export function advanceDragSession<T extends GridDragItem>(
  session: PendingDragSession,
  moveEvent: PointerEvent,
  itemsByPath: ReadonlyMap<string, T>,
  canReorder: boolean,
  canMoveToFolder: boolean,
  folderZoneAxis: FolderDropZoneAxis = "both",
): ActiveGridDrag | null {
  if (!session.active) {
    const dx = moveEvent.clientX - session.startX;
    const dy = moveEvent.clientY - session.startY;
    if (dx * dx + dy * dy <= DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) return null;
    session.active = true;
  }

  const hit = hitTestGridCard(session.cards, moveEvent.clientX, moveEvent.clientY, folderZoneAxis);
  if (hit?.path === session.sourcePath) {
    session.dropTargetPath = null;
    session.liveOrder = session.startOrder;
    return activeDragSnapshot(session, moveEvent.clientX, moveEvent.clientY);
  }

  const hoveredItem = hit ? itemsByPath.get(hit.path) : undefined;
  if (
    hoveredItem?.is_folder &&
    hit?.inFolderZone &&
    canMoveToFolder &&
    session.movingPaths.every((path) =>
      canMovePathIntoFolder(path, hoveredItem.path, Boolean(itemsByPath.get(path)?.is_folder)),
    )
  ) {
    session.dropTargetPath = hoveredItem.path;
    session.liveOrder = session.startOrder;
  } else {
    session.dropTargetPath = null;
    if (canReorder) {
      const targetPath =
        hoveredItem?.path ??
        nearestGridCardPath(session.cards, session.sourcePath, moveEvent.clientX, moveEvent.clientY);
      if (targetPath) {
        session.liveOrder = session.movingPaths.length > 1
          ? reorderSelectedPaths(session.startOrder, session.movingPaths, targetPath)
          : reorderPaths(session.startOrder, session.sourcePath, targetPath);
      }
    }
  }

  return activeDragSnapshot(session, moveEvent.clientX, moveEvent.clientY);
}

/** Attach global window listeners for an active or pending grid drag session. */
export function attachGridDragListeners(
  session: PendingDragSession,
  onMove: (event: PointerEvent) => void,
  onUp: () => void,
  onCancel: () => void,
): () => void {
  const disposables = new DisposableStore();
  const listeners: Array<readonly [keyof WindowEventMap, EventListener]> = [
    ["pointermove", onMove as EventListener],
    ["pointerup", onUp],
    ["pointercancel", onCancel],
    ["blur", onCancel],
    ["keydown", ((e: KeyboardEvent) => e.key === "Escape" && onCancel()) as EventListener],
    ["selectstart", (e: Event) => session.active && e.preventDefault()],
  ];
  for (const [type, listener] of listeners) disposables.addEventListener(window, type, listener);
  return () => disposables.dispose();
}

function swallowClickAfterDrag(event: MouseEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

/** Suppress the synthetic click emitted right after a completed drag release. */
export function scheduleClickSwallow(
  timerRef: { current: ReturnType<typeof setTimeout> | null },
): void {
  window.addEventListener("click", swallowClickAfterDrag, { capture: true, once: true });
  if (timerRef.current !== null) clearTimeout(timerRef.current);
  timerRef.current = setTimeout(() => {
    timerRef.current = null;
    window.removeEventListener("click", swallowClickAfterDrag, true);
  }, 0);
}

/** Clear any pending post-drag click-swallow listener and timer on unmount. */
export function clearClickSwallow(
  timerRef: { current: ReturnType<typeof setTimeout> | null },
): void {
  if (timerRef.current !== null) {
    clearTimeout(timerRef.current);
    timerRef.current = null;
  }
  window.removeEventListener("click", swallowClickAfterDrag, true);
}

/** Resolve whether a completed drag session moved items into a folder or reordered slots. */
export function resolveGridDropOutcome(
  session: PendingDragSession,
  baseOrder: readonly string[],
  canReorder: boolean,
):
  | { kind: "move"; paths: string[]; targetFolderPath: string }
  | { kind: "reorder"; nextOrder: string[] }
  | null {
  if (session.dropTargetPath) {
    return {
      kind: "move",
      paths: session.movingPaths.length > 1 ? session.movingPaths : [session.sourcePath],
      targetFolderPath: session.dropTargetPath,
    };
  }
  if (canReorder && !samePathOrder(session.liveOrder, baseOrder)) {
    return { kind: "reorder", nextOrder: session.liveOrder };
  }
  return null;
}
