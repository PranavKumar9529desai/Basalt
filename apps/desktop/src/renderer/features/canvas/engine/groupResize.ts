// Group selection overlay and proportional resize geometry for multi-select Canvas.
import { nodeBBox, unionBBox } from "./geometry";
import type { CanvasSceneStore } from "./sceneStore";
import { MIN_CONTAINER_DIMENSION, RESIZE_DIRECTIONS, type Rect, type ResizeDirection } from "./interactionLayer";

export const GROUP_SELECTION_PADDING = 10;

export interface GroupSelectionHandle {
  readonly element: HTMLDivElement;
  readonly hitElement: HTMLDivElement;
  sync(store: CanvasSceneStore, selection: ReadonlySet<string>, readOnly: boolean): void;
  destroy(): void;
}

export function selectionNodeCount(store: CanvasSceneStore, selection: ReadonlySet<string>): number {
  let count = 0;
  for (const id of selection) if (store.getNode(id)) count += 1;
  return count;
}

export function selectedGroupRect(store: CanvasSceneStore, selection: ReadonlySet<string>): Rect | null {
  const boxes = [];
  for (const id of selection) {
    const node = store.getNode(id);
    if (node) boxes.push(nodeBBox(node));
  }
  if (boxes.length < 2) return null;
  const union = unionBBox(boxes);
  return union
    ? { x: union.minX, y: union.minY, width: union.maxX - union.minX, height: union.maxY - union.minY }
    : null;
}

export function captureSelectionRects(store: CanvasSceneStore, selection: ReadonlySet<string>): Map<string, Rect> {
  const rects = new Map<string, Rect>();
  for (const id of selection) {
    const node = store.getNode(id);
    if (node) rects.set(id, { x: node.x, y: node.y, width: node.width, height: node.height });
  }
  return rects;
}

export function mountGroupSelection(worldEl: HTMLElement): GroupSelectionHandle {
  const doc = worldEl.ownerDocument;
  const hitElement = doc.createElement("div");
  hitElement.className = "canvas-selection-hit";
  hitElement.style.display = "none";
  const element = doc.createElement("div");
  element.className = "canvas-selection mod-group-selection";
  element.style.display = "none";
  element.style.pointerEvents = "none";
  for (const direction of RESIZE_DIRECTIONS) {
    const resizer = doc.createElement("div");
    resizer.className = "canvas-node-resizer";
    resizer.dataset.resize = direction;
    resizer.style.pointerEvents = "auto";
    element.appendChild(resizer);
  }
  worldEl.append(hitElement, element);
  const hide = (): void => {
    element.style.display = "none";
    hitElement.style.display = "none";
  };
  return {
    element,
    hitElement,
    sync(store, selection, readOnly) {
      const rect = readOnly ? null : selectedGroupRect(store, selection);
      if (!rect) { hide(); return; }
      const left = rect.x - GROUP_SELECTION_PADDING;
      const top = rect.y - GROUP_SELECTION_PADDING;
      const width = rect.width + GROUP_SELECTION_PADDING * 2;
      const height = rect.height + GROUP_SELECTION_PADDING * 2;
      for (const surface of [element, hitElement]) {
        surface.style.display = "";
        surface.style.left = `${left}px`;
        surface.style.top = `${top}px`;
        surface.style.width = `${width}px`;
        surface.style.height = `${height}px`;
      }
    },
    destroy() { element.remove(); hitElement.remove(); },
  };
}

function minimumSpan(startSpan: number, rects: Iterable<Rect>, axis: "width" | "height"): number {
  let smallest = Number.POSITIVE_INFINITY;
  for (const rect of rects) {
    const dimension = rect[axis];
    if (dimension > 0) smallest = Math.min(smallest, dimension);
  }
  if (!Number.isFinite(smallest) || smallest <= 0 || startSpan <= 0) return MIN_CONTAINER_DIMENSION;
  return Math.max(MIN_CONTAINER_DIMENSION, (MIN_CONTAINER_DIMENSION * startSpan) / smallest);
}

function lockAspectBounds(
  left: number, right: number, top: number, bottom: number,
  start: Rect, direction: ResizeDirection, ratio: number,
  minWidth: number, minHeight: number,
): { left: number; right: number; top: number; bottom: number } {
  const west = direction.includes("left"), east = direction.includes("right");
  const north = direction.includes("top"), south = direction.includes("bottom");
  let width = right - left, height = bottom - top;
  if ((west || east) && !(north || south)) height = width / ratio;
  else if ((north || south) && !(west || east)) width = height * ratio;
  else {
    const wc = Math.abs(width - start.width) / Math.max(1e-6, start.width);
    const hc = Math.abs(height - start.height) / Math.max(1e-6, start.height);
    if (wc >= hc) height = width / ratio; else width = height * ratio;
  }
  if (width < minWidth || height < minHeight) {
    const factor = Math.max(
      minWidth / Math.max(1e-6, width),
      minHeight / Math.max(1e-6, height),
    );
    width *= factor; height *= factor;
  }
  if (west) left = right - width; else if (east) right = left + width;
  else { const cx = (left + right) / 2; left = cx - width / 2; right = cx + width / 2; }
  if (north) top = bottom - height; else if (south) bottom = top + height;
  else { const cy = (top + bottom) / 2; top = cy - height / 2; bottom = cy + height / 2; }
  return { left, right, top, bottom };
}

export function computeGroupResize(
  start: Rect,
  originals: ReadonlyMap<string, Rect>,
  direction: ResizeDirection,
  dx: number,
  dy: number,
  ratioLock: boolean,
): Map<string, Rect> {
  const minWidth = minimumSpan(start.width, originals.values(), "width");
  const minHeight = minimumSpan(start.height, originals.values(), "height");
  const west = direction.includes("left"), east = direction.includes("right");
  const north = direction.includes("top"), south = direction.includes("bottom");
  let left = start.x, right = start.x + start.width;
  let top = start.y, bottom = start.y + start.height;
  if (west) left = Math.min(right - minWidth, start.x + dx);
  if (east) right = Math.max(left + minWidth, start.x + start.width + dx);
  if (north) top = Math.min(bottom - minHeight, start.y + dy);
  if (south) bottom = Math.max(top + minHeight, start.y + start.height + dy);
  if (ratioLock && start.width > 0 && start.height > 0) {
    ({ left, right, top, bottom } = lockAspectBounds(
      left, right, top, bottom, start, direction, start.width / start.height, minWidth, minHeight,
    ));
  }
  const width = Math.max(minWidth, right - left);
  const height = Math.max(minHeight, bottom - top);
  const scaleX = start.width > 0 ? width / start.width : 1;
  const scaleY = start.height > 0 ? height / start.height : 1;
  const rects = new Map<string, Rect>();
  for (const [id, rect] of originals) {
    rects.set(id, {
      x: Math.round(left + (rect.x - start.x) * scaleX),
      y: Math.round(top + (rect.y - start.y) * scaleY),
      width: Math.max(MIN_CONTAINER_DIMENSION, Math.round(rect.width * scaleX)),
      height: Math.max(MIN_CONTAINER_DIMENSION, Math.round(rect.height * scaleY)),
    });
  }
  return rects;
}
