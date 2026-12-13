import type {
  FolderDropZoneAxis,
  GridCardHit,
  GridCardSnapshot,
  VirtualGridLayout,
} from "./gridDragTypes";

const FOLDER_INNER_ZONE_RATIO = 0.6;
const DEFAULT_EDGE_ZONE_PX = 40;
const DEFAULT_MAX_SCROLL_SPEED_PX = 14;

/** Compute viewport rect for item `index` inside a deterministic virtual grid/list. */
export function computeVirtualSlotRect(
  path: string,
  index: number,
  layout: Pick<
    VirtualGridLayout,
    "columnCount" | "itemWidth" | "itemHeight" | "gap" | "paddingInline" | "paddingTop"
  >,
  origin: { left: number; top: number; scrollTop: number },
): GridCardSnapshot {
  const cols = Math.max(1, layout.columnCount);
  const col = index % cols;
  const row = Math.floor(index / cols);
  return {
    path,
    left: origin.left + layout.paddingInline + col * (layout.itemWidth + layout.gap),
    top:
      origin.top +
      layout.paddingTop -
      origin.scrollTop +
      row * (layout.itemHeight + layout.gap),
    width: layout.itemWidth,
    height: layout.itemHeight,
  };
}

/** Compute vertical auto-scroll velocity (px/frame) when pointer nears top/bottom scroll edges. */
export function computeEdgeScrollVelocity(
  clientY: number,
  containerTop: number,
  containerBottom: number,
  edgeZonePx = DEFAULT_EDGE_ZONE_PX,
  maxSpeedPx = DEFAULT_MAX_SCROLL_SPEED_PX,
): number {
  if (containerBottom <= containerTop || edgeZonePx <= 0) return 0;
  if (clientY < containerTop + edgeZonePx) {
    const ratio = Math.min(1, Math.max(0, (containerTop + edgeZonePx - clientY) / edgeZonePx));
    return -Math.round(ratio * maxSpeedPx);
  }
  if (clientY > containerBottom - edgeZonePx) {
    const ratio = Math.min(1, Math.max(0, (clientY - (containerBottom - edgeZonePx)) / edgeZonePx));
    return Math.round(ratio * maxSpeedPx);
  }
  return 0;
}

/** Hit-test virtualized slots directly from deterministic layout geometry. */
export function hitTestVirtualGrid(
  paths: readonly string[],
  layout: Pick<
    VirtualGridLayout,
    "columnCount" | "itemWidth" | "itemHeight" | "gap" | "paddingInline" | "paddingTop"
  >,
  origin: { left: number; top: number; scrollTop: number },
  clientX: number,
  clientY: number,
  axis: FolderDropZoneAxis = "both",
): { hit: GridCardHit; slot: GridCardSnapshot } | null {
  if (paths.length === 0 || layout.itemWidth <= 0 || layout.itemHeight <= 0) return null;
  const cols = Math.max(1, layout.columnCount);
  const strideX = layout.itemWidth + layout.gap;
  const strideY = layout.itemHeight + layout.gap;
  const relX = clientX - (origin.left + layout.paddingInline);
  const relY = clientY - (origin.top + layout.paddingTop - origin.scrollTop);
  if (relX < 0 || relY < 0) return null;
  const col = Math.floor(relX / strideX);
  const row = Math.floor(relY / strideY);
  if (col < 0 || col >= cols || row < 0) return null;
  const index = row * cols + col;
  if (index >= paths.length) return null;
  const slot = computeVirtualSlotRect(paths[index], index, layout, origin);
  if (
    clientX < slot.left ||
    clientX > slot.left + slot.width ||
    clientY < slot.top ||
    clientY > slot.top + slot.height
  ) {
    return null;
  }
  return {
    hit: {
      path: slot.path,
      inFolderZone: inFolderInnerZone(slot, clientX, clientY, axis),
    },
    slot,
  };
}

/** Nearest virtual slot path to `(clientX, clientY)` when pointer is in a gap or outside bounds. */
export function nearestVirtualGridCardPath(
  paths: readonly string[],
  sourcePath: string,
  layout: Pick<
    VirtualGridLayout,
    "columnCount" | "itemWidth" | "itemHeight" | "gap" | "paddingInline" | "paddingTop"
  >,
  origin: { left: number; top: number; scrollTop: number },
  clientX: number,
  clientY: number,
): string | null {
  if (paths.length === 0) return null;
  const cols = Math.max(1, layout.columnCount);
  const strideX = Math.max(1, layout.itemWidth + layout.gap);
  const strideY = Math.max(1, layout.itemHeight + layout.gap);
  const relX = clientX - (origin.left + layout.paddingInline);
  const relY = clientY - (origin.top + layout.paddingTop - origin.scrollTop);
  const approxRow = Math.max(0, Math.floor(relY / strideY));
  const approxCol = Math.max(0, Math.min(cols - 1, Math.floor(relX / strideX)));
  const maxRow = Math.floor((paths.length - 1) / cols);
  const startRow = Math.max(0, Math.min(maxRow, approxRow - 1));
  const endRow = Math.min(maxRow, approxRow + 1);

  let nearest: string | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (let row = startRow; row <= endRow; row += 1) {
    for (let col = Math.max(0, approxCol - 1); col <= Math.min(cols - 1, approxCol + 1); col += 1) {
      const index = row * cols + col;
      if (index >= paths.length) continue;
      const path = paths[index];
      if (path === sourcePath) continue;
      const slot = computeVirtualSlotRect(path, index, layout, origin);
      const distance = distanceSquaredToCard(slot, clientX, clientY);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = path;
      }
    }
  }
  return nearest;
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
