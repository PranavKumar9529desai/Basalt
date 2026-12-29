// Shared DOM overlays, gesture math, and input helpers for the Canvas interaction controller.
import { isEditableTarget } from "@workspace/utils";
import { createIconSvg } from "@workspace/icons";
import type { CanvasContextTarget } from "../chrome/chromeHost";
import type { CanvasEdgeDraft } from "../render/edgeRenderer";
import type { CanvasNodeRenderer } from "../render/nodeRenderer";
import type { CanvasEdge, CanvasNode, Side } from "../types";
import type { CanvasCamera } from "./camera";
import { inferSide, nodeBBox, sideMidpoint, unionBBox, type BBox, type Point } from "./geometry";
import type { CanvasSceneStore } from "./sceneStore";
import { computeDragSnap, computeResizeSnap, type SnapGuideline } from "./snapping";

export const MIN_CONTAINER_DIMENSION = 50;
export const CONNECT_SNAP_PX = 15;
export const AUTO_PAN_MARGIN = 30;
export const AUTO_PAN_OVERFLOW_LIMIT = 40;
export const DRAG_THRESHOLD = 3;
export const SIDES: readonly Side[] = ["top", "right", "bottom", "left"];
export const RESIZE_DIRECTIONS = ["top", "right", "bottom", "left", "topleft", "topright", "bottomleft", "bottomright"] as const;
export type ResizeDirection = (typeof RESIZE_DIRECTIONS)[number];
export const CHROME_SELECTOR =
  "[data-canvas-controls], [data-canvas-card-menu], [data-canvas-selection-menu], " +
  "[data-canvas-edge-drop-menu], [data-canvas-context-menu], .canvas-menu-container, .canvas-path-label-wrapper";
const KEY_GUARD_SELECTOR = `${CHROME_SELECTOR}, .canvas-link-input, .canvas-card-editor`;

export interface Rect { x: number; y: number; width: number; height: number; }
export interface DragMods { shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; }
export interface ConnectionTarget { node: CanvasNode; side: Side; }

export function pointOf(event: { clientX: number; clientY: number }): Point { return { x: event.clientX, y: event.clientY }; }
export function modsOf(event: PointerEvent): DragMods {
  return { shiftKey: event.shiftKey, altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey };
}
export function asElement(target: EventTarget | null): Element | null { return target instanceof Element ? target : null; }
export function isCanvasEditableTarget(target: EventTarget | null): boolean {
  const el = asElement(target);
  if (!el) return false;
  if (el.closest('input, textarea, [contenteditable="true"], .cm-editor')) return true;
  return isEditableTarget(target) && !el.closest('[contenteditable="false"]');
}
export function pointBox(point: Point): BBox { return { minX: point.x - 1, minY: point.y - 1, maxX: point.x + 1, maxY: point.y + 1 }; }
export function rectBBox(rect: Rect): BBox { return { minX: rect.x, minY: rect.y, maxX: rect.x + rect.width, maxY: rect.y + rect.height }; }
export function frameRequest(cb: FrameRequestCallback): number {
  return typeof requestAnimationFrame === "function" ? requestAnimationFrame(cb) : window.setTimeout(() => cb(performance.now()), 16);
}
export function frameCancel(id: number): void {
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id); else window.clearTimeout(id);
}

export function computeAutoPanDelta(localX: number, localY: number, width: number, height: number, scale: number): Point {
  const clamp = (v: number): number => Math.max(-AUTO_PAN_OVERFLOW_LIMIT, Math.min(AUTO_PAN_OVERFLOW_LIMIT, v));
  let ox = 0, oy = 0;
  if (localX < AUTO_PAN_MARGIN) ox = localX - AUTO_PAN_MARGIN;
  else if (localX > width - AUTO_PAN_MARGIN) ox = localX - (width - AUTO_PAN_MARGIN);
  if (localY < AUTO_PAN_MARGIN) oy = localY - AUTO_PAN_MARGIN;
  else if (localY > height - AUTO_PAN_MARGIN) oy = localY - (height - AUTO_PAN_MARGIN);
  const factor = 0.5 / Math.sqrt(Math.max(1e-6, scale));
  return { x: clamp(ox) * factor, y: clamp(oy) * factor };
}

export function handleDragWithPan(client: Point, rect: { left: number; top: number; width: number; height: number }, scale: number): Point {
  return computeAutoPanDelta(client.x - rect.left, client.y - rect.top, rect.width, rect.height, scale);
}

export function findConnectionTarget(pt: Point, exclude: ReadonlySet<string>, scale: number, nodes: Iterable<CanvasNode>): ConnectionTarget | null {
  const threshold = CONNECT_SNAP_PX / scale;
  let best: ConnectionTarget | null = null, bestDistance = Number.POSITIVE_INFINITY;
  for (const node of nodes) {
    if (exclude.has(node.id)) continue;
    const box = nodeBBox(node);
    const inside = pt.x >= box.minX && pt.x <= box.maxX && pt.y >= box.minY && pt.y <= box.maxY;
    let side: Side = "top", sideDistance = Number.POSITIVE_INFINITY;
    for (const candidate of SIDES) {
      const midpoint = sideMidpoint(box, candidate);
      const distance = Math.hypot(midpoint.x - pt.x, midpoint.y - pt.y);
      if (distance < sideDistance) { sideDistance = distance; side = candidate; }
    }
    if (!inside && sideDistance > threshold) continue;
    const distance = inside ? 0 : sideDistance;
    if (distance < bestDistance) { bestDistance = distance; best = { node, side }; }
  }
  return best;
}

function nearestSide(box: BBox, pt: Point): Side {
  let side: Side = "top", best = Number.POSITIVE_INFINITY;
  for (const candidate of SIDES) {
    const midpoint = sideMidpoint(box, candidate);
    const distance = Math.hypot(midpoint.x - pt.x, midpoint.y - pt.y);
    if (distance < best) { best = distance; side = candidate; }
  }
  return side;
}

export function connectDraft(source: CanvasNode, sourceSide: Side, world: Point, target: ConnectionTarget | null): CanvasEdgeDraft {
  const sourceBox = nodeBBox(source);
  const toPt = target ? sideMidpoint(nodeBBox(target.node), target.side) : world;
  const toSide = target ? target.side : inferSide(pointBox(world), sourceBox);
  return { fromPt: sideMidpoint(sourceBox, sourceSide), fromSide: sourceSide, toPt, toSide };
}

export function reconnectDraft(edge: CanvasEdge, detachEnd: "from" | "to", fixed: CanvasNode, world: Point, target: ConnectionTarget | null): CanvasEdgeDraft {
  const fixedBox = nodeBBox(fixed), fixedSide = detachEnd === "from" ? edge.toSide ?? "left" : edge.fromSide ?? "right", fixedPt = sideMidpoint(fixedBox, fixedSide);
  const movingPt = target ? sideMidpoint(nodeBBox(target.node), target.side) : world, movingSide = target ? target.side : nearestSide(fixedBox, world);
  const base = { fromEnd: edge.fromEnd, toEnd: edge.toEnd, color: edge.color };
  return detachEnd === "from"
    ? { fromPt: movingPt, fromSide: movingSide, toPt: fixedPt, toSide: fixedSide, ...base }
    : { fromPt: fixedPt, fromSide: fixedSide, toPt: movingPt, toSide: movingSide, ...base };
}

function lockAspect(left: number, right: number, top: number, bottom: number, start: Rect, direction: ResizeDirection, ratio: number) {
  const west = direction.includes("left"), east = direction.includes("right");
  const north = direction.includes("top"), south = direction.includes("bottom");
  let width = right - left, height = bottom - top;
  if ((west || east) && !(north || south)) height = width / ratio;
  else if ((north || south) && !(west || east)) width = height * ratio;
  else {
    const wc = Math.abs(width - start.width) / start.width, hc = Math.abs(height - start.height) / start.height;
    if (wc >= hc) height = width / ratio; else width = height * ratio;
  }
  if (width < MIN_CONTAINER_DIMENSION || height < MIN_CONTAINER_DIMENSION) {
    const f = Math.max(MIN_CONTAINER_DIMENSION / Math.max(1e-6, width), MIN_CONTAINER_DIMENSION / Math.max(1e-6, height));
    width *= f; height *= f;
  }
  if (west) left = right - width; else if (east) right = left + width;
  else { const cx = (left + right) / 2; left = cx - width / 2; right = cx + width / 2; }
  if (north) top = bottom - height; else if (south) bottom = top + height;
  else { const cy = (top + bottom) / 2; top = cy - height / 2; bottom = cy + height / 2; }
  return { left, right, top, bottom };
}

export interface ResizeComputeInput {
  start: Rect; direction: ResizeDirection; dx: number; dy: number; ratioLock: boolean;
  candidates: readonly BBox[]; scale: number; gridSpacing: number;
  snapToObjects: boolean; snapToGrid: boolean;
}

export function computeResizeRect(input: ResizeComputeInput): { rect: Rect; guidelines: SnapGuideline[] } {
  const { start, direction, dx, dy } = input;
  const west = direction.includes("left"), east = direction.includes("right");
  const north = direction.includes("top"), south = direction.includes("bottom");
  let left = start.x, right = start.x + start.width, top = start.y, bottom = start.y + start.height;
  if (west) left = Math.min(right - MIN_CONTAINER_DIMENSION, start.x + dx);
  if (east) right = Math.max(left + MIN_CONTAINER_DIMENSION, start.x + start.width + dx);
  if (north) top = Math.min(bottom - MIN_CONTAINER_DIMENSION, start.y + dy);
  if (south) bottom = Math.max(top + MIN_CONTAINER_DIMENSION, start.y + start.height + dy);
  const ratio = start.width / start.height;
  if (input.ratioLock) ({ left, right, top, bottom } = lockAspect(left, right, top, bottom, start, direction, ratio));
  const base = {
    candidates: input.candidates, scale: input.scale, gridSpacing: input.gridSpacing,
    snapToObjects: input.snapToObjects, snapToGrid: input.snapToGrid,
  };
  const guidelines: SnapGuideline[] = [];
  if (west || east) {
    const snap = computeResizeSnap({ ...base, value: west ? left : right, axis: "x" });
    if (west) left = Math.min(snap.value, right - MIN_CONTAINER_DIMENSION);
    else right = Math.max(snap.value, left + MIN_CONTAINER_DIMENSION);
    if (snap.guideline) guidelines.push(snap.guideline);
  }
  if (north || south) {
    const snap = computeResizeSnap({ ...base, value: north ? top : bottom, axis: "y" });
    if (north) top = Math.min(snap.value, bottom - MIN_CONTAINER_DIMENSION);
    else bottom = Math.max(snap.value, top + MIN_CONTAINER_DIMENSION);
    if (snap.guideline) guidelines.push(snap.guideline);
  }
  if (input.ratioLock) ({ left, right, top, bottom } = lockAspect(left, right, top, bottom, start, direction, ratio));
  return {
    rect: {
      x: Math.round(left), y: Math.round(top),
      width: Math.max(MIN_CONTAINER_DIMENSION, Math.round(right - left)),
      height: Math.max(MIN_CONTAINER_DIMENSION, Math.round(bottom - top)),
    },
    guidelines,
  };
}

export interface DragMoveInput {
  originals: ReadonlyMap<string, Rect>; ids: readonly string[]; dx: number; dy: number; shiftKey: boolean;
  candidates: readonly BBox[]; scale: number; gridSpacing: number; snapToObjects: boolean; snapToGrid: boolean;
}

export function computeDragMove(input: DragMoveInput): { positions: Map<string, Point>; guidelines: readonly SnapGuideline[] } {
  let dx = input.dx, dy = input.dy;
  if (input.shiftKey) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; }
  const boxes = input.ids.map((id) => input.originals.get(id)).filter((r): r is Rect => Boolean(r)).map((r) => {
    const b = rectBBox(r);
    return { minX: b.minX + dx, minY: b.minY + dy, maxX: b.maxX + dx, maxY: b.maxY + dy };
  });
  const movingBBox = unionBBox(boxes);
  const positions = new Map<string, Point>();
  if (!movingBBox) return { positions, guidelines: [] };
  const snap = computeDragSnap({
    movingBBox, candidates: input.candidates, scale: input.scale, gridSpacing: input.gridSpacing,
    snapToObjects: input.snapToObjects, snapToGrid: input.snapToGrid,
  });
  dx += snap.dx; dy += snap.dy;
  for (const id of input.ids) {
    const o = input.originals.get(id);
    if (o) positions.set(id, { x: o.x + dx, y: o.y + dy });
  }
  return { positions, guidelines: snap.guidelines };
}

export function collectDragIds(store: CanvasSceneStore, selection: ReadonlySet<string>): { roots: string[]; ids: string[] } {
  const roots: string[] = [];
  for (const id of selection) if (store.getNode(id)) roots.push(id);
  const ids = new Set(roots);
  for (const id of roots) {
    const node = store.getNode(id);
    if (!node || node.type !== "group") continue;
    for (const child of store.getContainingNodes(nodeBBox(node))) ids.add(child.id);
  }
  return { roots, ids: Array.from(ids) };
}

export function snapCandidatesFor(store: CanvasSceneStore, exclude: ReadonlySet<string>, groupMode: boolean): BBox[] {
  const out: BBox[] = [];
  for (const node of store.nodes.values()) {
    if (exclude.has(node.id) || (node.type === "group") !== groupMode) continue;
    out.push(nodeBBox(node));
  }
  return out;
}

export function createDuplicateProxies(worldEl: HTMLElement, ids: readonly string[], originals: ReadonlyMap<string, Rect>): HTMLElement[] {
  const doc = worldEl.ownerDocument;
  const proxies: HTMLElement[] = [];
  for (const id of ids) {
    const o = originals.get(id);
    if (!o) continue;
    const proxy = doc.createElement("div");
    proxy.className = "canvas-node is-dummy";
    proxy.style.cssText = `position:absolute;left:0;top:0;pointer-events:none;transform:translate(${o.x}px, ${o.y}px);width:${o.width}px;height:${o.height}px`;
    const box = doc.createElement("div");
    box.className = "canvas-node-container";
    proxy.appendChild(box); worldEl.appendChild(proxy); proxies.push(proxy);
  }
  return proxies;
}

export function updateDuplicateProxies(proxies: readonly HTMLElement[], ids: readonly string[], positions: ReadonlyMap<string, Point>): void {
  ids.forEach((id, i) => {
    const proxy = proxies[i], p = positions.get(id);
    if (proxy && p) proxy.style.transform = `translate(${p.x}px, ${p.y}px)`;
  });
}

export function removeDuplicateProxies(proxies: HTMLElement[]): void {
  for (const proxy of proxies) proxy.remove();
  proxies.length = 0;
}

export function commitDuplicateNodes(
  store: CanvasSceneStore, ids: readonly string[], roots: readonly string[],
  originals: ReadonlyMap<string, Rect>, positions: ReadonlyMap<string, Point>,
  createId: (prefix: string) => string,
): string[] {
  const mapping = new Map<string, string>(), cloned = new Set<string>();
  store.batch(() => {
    for (const id of ids) {
      const node = store.getNode(id), o = originals.get(id);
      if (!node || !o) continue;
      const p = positions.get(id) ?? { x: o.x, y: o.y };
      const cloneId = createId("node");
      mapping.set(id, cloneId); cloned.add(cloneId);
      store.addNode({ ...node, id: cloneId, x: Math.round(p.x), y: Math.round(p.y) } as CanvasNode);
      store.updateNode(id, { x: o.x, y: o.y });
    }
    for (const edge of Array.from(store.edges.values())) {
      const from = mapping.get(edge.fromNode), to = mapping.get(edge.toNode);
      if (from && to) store.addEdge({ ...edge, id: createId("edge"), fromNode: from, toNode: to });
    }
  });
  const selected: string[] = [];
  for (const id of roots.length > 0 ? roots : ids) {
    const mapped = mapping.get(id);
    if (mapped) selected.push(mapped);
  }
  if (selected.length === 0) for (const id of cloned) selected.push(id);
  return selected;
}

export function resolveCanvasContextTarget(store: CanvasSceneStore, target: Element, world: Point): CanvasContextTarget {
  const nodeEl = target.closest<HTMLElement>(".canvas-node[data-node-id]");
  const node = nodeEl?.dataset.nodeId ? store.getNode(nodeEl.dataset.nodeId) : undefined;
  if (node) {
    return {
      kind: "node", id: node.id, nodeType: node.type,
      editable: node.type !== "file", canConvertToFile: node.type === "text",
    };
  }
  const edgeEl = target.closest<HTMLElement>("[data-edge-id]");
  const edge = edgeEl && !edgeEl.hasAttribute("data-draft-edge") && edgeEl.dataset.edgeId
    ? store.getEdge(edgeEl.dataset.edgeId) : undefined;
  if (edge) return { kind: "edge", id: edge.id, label: edge.label };
  return { kind: "background", wx: world.x, wy: world.y };
}

export interface KeyboardContext {
  readOnly: boolean; selection: Set<string>; store: CanvasSceneStore; camera: CanvasCamera;
  nodeRenderer: CanvasNodeRenderer; hasGesture: boolean;
  cancelGesture(): void; notifySelection(): void; setSpaceHeld(held: boolean): void;
}

function selectionBBox(ctx: KeyboardContext): BBox | null {
  const boxes: BBox[] = [];
  for (const id of ctx.selection) {
    const node = ctx.store.getNode(id);
    if (node) { boxes.push(nodeBBox(node)); continue; }
    const edge = ctx.store.getEdge(id);
    if (!edge) continue;
    const from = ctx.store.getNode(edge.fromNode), to = ctx.store.getNode(edge.toNode);
    if (from) boxes.push(nodeBBox(from));
    if (to) boxes.push(nodeBBox(to));
  }
  return unionBBox(boxes);
}

export function handleCanvasKeyDown(e: KeyboardEvent, ctx: KeyboardContext): void {
  if (isCanvasEditableTarget(e.target) || asElement(e.target)?.closest(KEY_GUARD_SELECTOR)) return;
  const key = e.key, lower = key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (key === " " || key === "Spacebar" || e.code === "Space") {
    const editingId = ctx.nodeRenderer.getEditingNodeId();
    if (e.repeat || (editingId && ctx.store.getNode(editingId)?.type === "text")) return;
    e.preventDefault(); ctx.setSpaceHeld(true); return;
  }
  if (mod && lower === "z") {
    e.preventDefault();
    if (!ctx.readOnly) { if (e.shiftKey) ctx.store.redo(); else ctx.store.undo(); }
    return;
  }
  if (mod && lower === "y") { e.preventDefault(); if (!ctx.readOnly) ctx.store.redo(); return; }
  if (mod && lower === "a") {
    e.preventDefault();
    ctx.selection.clear();
    for (const id of ctx.store.nodes.keys()) ctx.selection.add(id);
    ctx.notifySelection(); return;
  }
  const shiftDigit = e.shiftKey && !mod;
  if (shiftDigit && (e.code === "Digit1" || key === "1" || key === "!")) {
    e.preventDefault();
    const bbox = unionBBox(Array.from(ctx.store.nodes.values(), nodeBBox));
    if (bbox) ctx.camera.zoomToBbox(bbox);
    return;
  }
  if (shiftDigit && (e.code === "Digit2" || key === "2" || key === "@")) {
    e.preventDefault();
    const bbox = selectionBBox(ctx);
    if (bbox) ctx.camera.zoomToBbox(bbox);
    return;
  }
  if (key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown") {
    if (ctx.readOnly) return;
    e.preventDefault();
    const step = ctx.camera.gridSpacing() * (e.shiftKey ? 5 : 1);
    let dx = 0, dy = 0;
    if (key === "ArrowLeft") dx = -step; else if (key === "ArrowRight") dx = step;
    else if (key === "ArrowUp") dy = -step; else dy = step;
    const { ids } = collectDragIds(ctx.store, ctx.selection);
    if (ids.length === 0) return;
    ctx.store.moveNodes(ids, dx, dy); ctx.store.pushHistory(); return;
  }
  if (key === "Delete" || key === "Backspace") {
    e.preventDefault();
    if (ctx.readOnly) return;
    const nodeIds: string[] = [], edgeIds: string[] = [];
    for (const id of ctx.selection) {
      if (ctx.store.getNode(id)) nodeIds.push(id);
      else if (ctx.store.getEdge(id)) edgeIds.push(id);
    }
    if (nodeIds.length === 0 && edgeIds.length === 0) return;
    ctx.store.batch(() => {
      if (nodeIds.length > 0) ctx.store.removeNodes(nodeIds);
      if (edgeIds.length > 0) ctx.store.removeEdges(edgeIds);
    });
    ctx.selection.clear(); ctx.notifySelection(); return;
  }
  if (key === "Escape") {
    e.preventDefault();
    if (ctx.hasGesture) { ctx.cancelGesture(); return; }
    if (ctx.selection.size > 0) { ctx.selection.clear(); ctx.notifySelection(); }
  }
}

export function handleCanvasKeyUp(event: KeyboardEvent, onSpace: (held: boolean) => void): void {
  if (event.key !== " " && event.key !== "Spacebar" && event.code !== "Space") return;
  onSpace(false);
}

export interface InteractionLayerHandle {
  readonly element: HTMLDivElement;
  setNode(node: Pick<CanvasNode, "id" | "x" | "y" | "width" | "height"> | null): void;
  targetNodeId(): string | null;
  destroy(): void;
}

export function mountInteractionLayer(worldEl: HTMLElement): InteractionLayerHandle {
  const doc = worldEl.ownerDocument, element = doc.createElement("div");
  element.className = "canvas-node-interaction-layer"; element.style.display = "none";
  for (const direction of RESIZE_DIRECTIONS) {
    const resizer = doc.createElement("div");
    resizer.className = "canvas-node-resizer"; resizer.dataset.resize = direction;
    if ((SIDES as readonly string[]).includes(direction)) {
      const point = doc.createElement("div");
      point.className = "canvas-node-connection-point"; point.dataset.side = direction;
      point.setAttribute("aria-hidden", "true"); resizer.appendChild(point);
    }
    element.appendChild(resizer);
  }
  worldEl.appendChild(element);
  return {
    element,
    setNode(node) {
      if (!node) { element.style.display = "none"; delete element.dataset.nodeId; return; }
      element.style.display = "";
      element.style.transform = `translate(${node.x}px, ${node.y}px)`;
      element.style.width = `${node.width}px`; element.style.height = `${node.height}px`;
      element.dataset.nodeId = node.id;
    },
    targetNodeId() { return element.dataset.nodeId ?? null; },
    destroy() { element.remove(); },
  };
}

export interface SnapGuideHandle {
  readonly element: SVGSVGElement; render(guidelines: readonly SnapGuideline[]): void;
  clear(): void; destroy(): void;
}

export function mountSnapGuides(worldEl: HTMLElement): SnapGuideHandle {
  const doc = worldEl.ownerDocument;
  const element = createIconSvg("minus", { className: "canvas-snaps" }, doc)!;
  const template = element.querySelector("path")!;
  for (const attr of ["viewBox", "width", "height", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin"]) {
    element.removeAttribute(attr);
  }
  element.replaceChildren(); element.style.display = "none"; worldEl.appendChild(element);
  const appendPath = (d: string, attrs: Record<string, string>): void => {
    const path = template.cloneNode(false) as SVGPathElement;
    path.setAttribute("d", d);
    for (const [name, value] of Object.entries(attrs)) path.setAttribute(name, value);
    element.appendChild(path);
  };
  const clear = (): void => { element.replaceChildren(); element.style.display = "none"; };
  return {
    element,
    render(guidelines) {
      clear();
      if (guidelines.length === 0) return;
      element.style.display = "";
      for (const guide of guidelines) {
        appendPath(`M${guide.from.x} ${guide.from.y} L${guide.to.x} ${guide.to.y}`, {
          fill: "none", stroke: "var(--sat-accent-primary)", "stroke-width": "1", "data-axis": guide.axis,
        });
        for (const point of guide.points) {
          const r = 4;
          appendPath(`M${point.x - r} ${point.y} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0 Z`, {
            fill: "var(--sat-accent-primary)", stroke: "none",
          });
        }
      }
    },
    clear, destroy() { element.remove(); },
  };
}

export interface MarqueeHandle {
  readonly element: HTMLDivElement; show(left: number, top: number, width: number, height: number): void;
  hide(): void; destroy(): void;
}

export function mountMarquee(wrapperEl: HTMLElement): MarqueeHandle {
  const element = wrapperEl.ownerDocument.createElement("div");
  element.className = "canvas-marquee"; element.style.display = "none"; wrapperEl.appendChild(element);
  return {
    element,
    show(left, top, width, height) {
      element.style.display = ""; element.style.left = `${left}px`; element.style.top = `${top}px`;
      element.style.width = `${width}px`; element.style.height = `${height}px`;
    },
    hide() { element.style.display = "none"; },
    destroy() { element.remove(); },
  };
}

export interface MoverHandle {
  readonly element: HTMLDivElement; setActive(active: boolean): void; destroy(): void;
}

export function mountMover(wrapperEl: HTMLElement): MoverHandle {
  const element = wrapperEl.ownerDocument.createElement("div");
  element.className = "canvas-mover"; element.style.display = "none"; wrapperEl.appendChild(element);
  return {
    element,
    setActive(active) { element.style.display = active ? "" : "none"; },
    destroy() { element.remove(); },
  };
}
