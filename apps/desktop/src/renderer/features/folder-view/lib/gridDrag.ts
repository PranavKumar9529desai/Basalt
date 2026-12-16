import { normalizePath } from "@workspace/utils";
import { hitTestGridCard, hitTestVirtualGrid, nearestGridCardPath, nearestVirtualGridCardPath } from "./gridDragGeometry";
import type {
  ActiveGridDrag,
  FolderDropZoneAxis,
  GridCardSnapshot,
  GridDragItem,
  PendingDragSession,
  VirtualGridLayout,
} from "./gridDragTypes";

export type {
  ActiveGridDrag,
  FolderDropZoneAxis,
  GridCardHit,
  GridCardSnapshot,
  GridDragItem,
  GridRect,
  PendingDragSession,
  SettlingGridDrag,
  VirtualGridLayout,
} from "./gridDragTypes";
export {
  computeEdgeScrollVelocity,
  computeVirtualSlotRect,
  hitTestGridCard,
  hitTestVirtualGrid,
  nearestGridCardPath,
  nearestVirtualGridCardPath,
} from "./gridDragGeometry";
export {
  attachGridDragListeners,
  clearClickSwallow,
  isCardControlTarget,
  parseTransformTranslate,
  scheduleClickSwallow,
  snapshotGridCards,
} from "./gridDragDom";

const MAGNETIC_PULL_RATIO = 0.45;
const MAGNETIC_PULL_MAX_PX = 28;
const DRAG_THRESHOLD_PX = 6;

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
  const width = hasCardRect ? cardRect.width : fallbackWidth;
  const height = hasCardRect ? cardRect.height : fallbackHeight;
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  return {
    sourcePath: item.path,
    isFolder: Boolean(item.is_folder),
    movingCount: movingPaths.length,
    startX: clientX,
    startY: clientY,
    offsetX: hasCardRect ? clientX - cardRect.left : clientX,
    offsetY: hasCardRect ? clientY - cardRect.top : clientY,
    width,
    height,
    sourceRect: {
      left: hasCardRect ? cardRect.left : Math.max(0, clientX - width / 2),
      top: hasCardRect ? cardRect.top : Math.max(0, clientY - height / 2),
      width,
      height,
    },
    grabX: hasCardRect ? clamp01((clientX - cardRect.left) / width) : 0.5,
    grabY: hasCardRect ? clamp01((clientY - cardRect.top) / height) : 0.5,
    active: false,
    dropTargetPath: null,
    startOrder: baseOrder,
    liveOrder: baseOrder,
    cards,
    movingPaths,
  };
}

function clampMagnetic(delta: number): number {
  const scaled = delta * MAGNETIC_PULL_RATIO;
  return Math.max(-MAGNETIC_PULL_MAX_PX, Math.min(MAGNETIC_PULL_MAX_PX, scaled));
}

function activeDragSnapshot(
  session: PendingDragSession,
  clientX: number,
  clientY: number,
  targetSlot?: GridCardSnapshot,
  folderZoneAxis: FolderDropZoneAxis = "both",
): ActiveGridDrag {
  let magneticX = 0;
  let magneticY = 0;
  if (session.dropTargetPath && targetSlot) {
    const pocketCenterX = targetSlot.left + targetSlot.width / 2;
    const pocketCenterY =
      targetSlot.top + targetSlot.height * (folderZoneAxis === "vertical" ? 0.5 : 0.72);
    magneticX = clampMagnetic(pocketCenterX - clientX);
    magneticY = clampMagnetic(pocketCenterY - clientY);
  }
  return {
    sourcePath: session.sourcePath,
    isFolder: session.isFolder,
    movingCount: session.movingPaths.length,
    currentX: clientX,
    currentY: clientY,
    offsetX: session.offsetX,
    offsetY: session.offsetY,
    magneticX,
    magneticY,
    width: session.width,
    height: session.height,
    sourceRect: session.sourceRect,
    grabX: session.grabX,
    grabY: session.grabY,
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
  moveEvent: Pick<PointerEvent, "clientX" | "clientY">,
  itemsByPath: ReadonlyMap<string, T>,
  canReorder: boolean,
  canMoveToFolder: boolean,
  folderZoneAxis: FolderDropZoneAxis = "both",
  virtualLayout?: VirtualGridLayout,
): ActiveGridDrag | null {
  if (!session.active) {
    const dx = moveEvent.clientX - session.startX;
    const dy = moveEvent.clientY - session.startY;
    if (dx * dx + dy * dy <= DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) return null;
    session.active = true;
  }

  const origin = virtualLayout?.getOrigin();
  const virtualHit =
    virtualLayout && origin
      ? hitTestVirtualGrid(
          session.startOrder,
          virtualLayout,
          origin,
          moveEvent.clientX,
          moveEvent.clientY,
          folderZoneAxis,
        )
      : null;
  const hit = virtualHit
    ? virtualHit.hit
    : hitTestGridCard(session.cards, moveEvent.clientX, moveEvent.clientY, folderZoneAxis);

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
    const targetSlot =
      virtualHit?.slot ?? session.cards.find((card) => card.path === hoveredItem.path);
    return activeDragSnapshot(
      session,
      moveEvent.clientX,
      moveEvent.clientY,
      targetSlot,
      folderZoneAxis,
    );
  }

  session.dropTargetPath = null;
  if (canReorder) {
    const targetPath =
      hoveredItem?.path ??
      (virtualLayout && origin
        ? nearestVirtualGridCardPath(
            session.startOrder,
            session.sourcePath,
            virtualLayout,
            origin,
            moveEvent.clientX,
            moveEvent.clientY,
          )
        : nearestGridCardPath(
            session.cards,
            session.sourcePath,
            moveEvent.clientX,
            moveEvent.clientY,
          ));
    if (targetPath) {
      session.liveOrder =
        session.movingPaths.length > 1
          ? reorderSelectedPaths(session.startOrder, session.movingPaths, targetPath)
          : reorderPaths(session.startOrder, session.sourcePath, targetPath);
    }
  }

  return activeDragSnapshot(session, moveEvent.clientX, moveEvent.clientY);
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
