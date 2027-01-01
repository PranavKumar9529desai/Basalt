// Native Canvas pointer, drag, edge, and keyboard interaction controller.
import { DisposableStore } from "@workspace/utils";
import type { CanvasContextTarget } from "../chrome/chromeHost";
import type { CanvasEdgeRenderer } from "../render/edgeRenderer";
import type { CanvasNodeRenderer } from "../render/nodeRenderer";
import type { CanvasEdge, CanvasNode, Side } from "../types";
import type { CanvasCamera } from "./camera";
import { bboxContains, bboxIntersects, connectionExcludeIds, inferSide, nodeBBox, sideMidpoint, type Point } from "./geometry";
import { captureSelectionRects, computeGroupResize, mountGroupSelection, pointInSelectedGroupBounds, selectedGroupRect, selectionNodeCount, type GroupSelectionHandle } from "./groupResize";
import { asElement, CHROME_SELECTOR, collectDragIds, commitDuplicateNodes, computeDragMove, computeResizeRect, connectDraft, createDuplicateProxies, DRAG_THRESHOLD, findConnectionTarget, frameCancel, frameRequest, handleCanvasKeyDown, handleCanvasKeyUp, handleDragWithPan, isCanvasEditableTarget, modsOf, mountInteractionLayer, mountMarquee, mountMover, mountSnapGuides, pointOf, reconnectDraft, removeDuplicateProxies, resolveCanvasContextTarget, snapCandidatesFor, updateDuplicateProxies, type DragMods, type InteractionLayerHandle, type KeyboardContext, type MarqueeHandle, type MoverHandle, type Rect, type ResizeDirection, type SnapGuideHandle } from "./interactionLayer";
import type { CanvasSceneStore } from "./sceneStore";

export { AUTO_PAN_MARGIN, AUTO_PAN_OVERFLOW_LIMIT, CONNECT_SNAP_PX, handleDragWithPan, MIN_CONTAINER_DIMENSION } from "./interactionLayer";

export interface CanvasInteractionDeps {
  wrapperEl: HTMLElement; worldEl?: HTMLElement; store: CanvasSceneStore; camera: CanvasCamera; nodeRenderer: CanvasNodeRenderer; edgeRenderer: CanvasEdgeRenderer;
  readOnly?: boolean; snapToGrid?: boolean; snapToObjects?: boolean;
  onSelectionChange?: (selection: ReadonlySet<string>) => void; onContextMenu?: (target: CanvasContextTarget, anchor: Point) => void;
  onEdgeDrop?: (clientAnchor: Point, flowPos: Point, sourceNodeId: string, sourceSide: Side) => boolean | void;
  onAddTextCard?: (at: Point) => void; onAutoFitNode?: (nodeId: string, axis: "width" | "height") => void; createId?: (prefix: string) => string;
}
export interface CanvasInteractionOptions { readOnly?: boolean; snapToGrid?: boolean; snapToObjects?: boolean; }
export interface CanvasInteractionController {
  readonly selection: Set<string>; readonly readonly: boolean; snapToGrid: boolean; snapToObjects: boolean;
  readonly isDragging: boolean; readonly isResizing: boolean; readonly isConnecting: boolean;
  attach(wrapperEl: HTMLElement, deps?: Partial<CanvasInteractionDeps>): void;
  setReadonly(value: boolean): void; setOptions(options: CanvasInteractionOptions): void; syncSelection(): void;
  /** Drop the uncommitted connection ghost (edge-drop menu commit/dismiss). */
  clearConnectDraft(): void;
  destroy(): void;
}
interface Gesture {
  kind: "pan" | "node" | "marquee" | "resize" | "group-resize" | "connect" | "reconnect";
  pointerId: number; button: number; started: boolean; moved: boolean;
  startClient: Point; startWorld: Point; lastClient: Point; lastMods: DragMods;
  nodeId?: string; edgeId?: string; roots?: string[]; dragIds?: string[];
  originals?: Map<string, Rect>; lastPositions?: Map<string, Point>; dir?: ResizeDirection; startRect?: Rect;
  sourceId?: string; sourceSide?: Side; detachEnd?: "from" | "to"; fixedNodeId?: string; edgeSnapshot?: CanvasEdge;
  shiftWasSelected?: boolean; collapseOnClick?: boolean; wasSoleEdge?: boolean; duplicate?: boolean; proxies?: HTMLElement[]; baseSelection?: Set<string>;
}
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform ?? "");
const snapOverrideHeld = (mods: DragMods): boolean => (isMac ? mods.ctrlKey : mods.altKey);
export function createCanvasInteractions(initialDeps: CanvasInteractionDeps): CanvasInteractionController {
  let deps = { ...initialDeps };
  let store = deps.store, camera = deps.camera, nodeRenderer = deps.nodeRenderer, edgeRenderer = deps.edgeRenderer, wrapperEl = deps.wrapperEl;
  let worldEl = deps.worldEl ?? wrapperEl.querySelector<HTMLElement>(".canvas") ?? wrapperEl;
  let readOnly = Boolean(deps.readOnly), snapToGrid = Boolean(deps.snapToGrid), snapToObjects = Boolean(deps.snapToObjects);
  let isDragging = false, isResizing = false, isConnecting = false, spaceHeld = false, suppressContextMenu = false, destroyed = false;
  let idCounter = 0, gesture: Gesture | null = null, autoPanFrame = 0, hoverFrame = 0;
  let hoverPoint: Point | null = null, layer: InteractionLayerHandle | null = null, snaps: SnapGuideHandle | null = null;
  let marquee: MarqueeHandle | null = null, mover: MoverHandle | null = null, groupSelection: GroupSelectionHandle | null = null;
  let bindings = new DisposableStore(), gestureStore = new DisposableStore();
  const selection = new Set<string>();

  const createId = (prefix: string): string => {
    if (deps.createId) return deps.createId(prefix);
    idCounter += 1; return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
  };
  const syncGroupSelection = (): void => { groupSelection?.sync(store, selection, readOnly); };
  const notifySelection = (): void => { syncGroupSelection(); deps.onSelectionChange?.(selection); };
  const measure = () => {
    const rect = wrapperEl.getBoundingClientRect();
    const width = rect.width || camera.viewportWidth || wrapperEl.clientWidth || 0;
    const height = rect.height || camera.viewportHeight || wrapperEl.clientHeight || 0;
    return { left: rect.left, top: rect.top, width, height };
  };
  const toWorld = (client: Point): Point => {
    const m = measure();
    return camera.posFromDom({ x: client.x - (m.left + m.width / 2), y: client.y - (m.top + m.height / 2) });
  };
  const toLocalDom = (world: Point): Point => {
    const m = measure();
    return { x: (world.x - camera.x) * camera.scale + m.width / 2, y: (world.y - camera.y) * camera.scale + m.height / 2 };
  };
  const stopAutoPan = (): void => { if (autoPanFrame !== 0) frameCancel(autoPanFrame); autoPanFrame = 0; };
  const startAutoPan = (): void => {
    if (autoPanFrame !== 0) return;
    let last = performance.now();
    const tick = (now: number): void => {
      autoPanFrame = 0;
      const active = gesture;
      if (!active || !active.started) return;
      const dt = Math.min(64, Math.max(0, now - last)); last = now;
      const pan = handleDragWithPan(active.lastClient, measure(), camera.scale);
      if (pan.x !== 0 || pan.y !== 0) {
        const frames = dt > 0 ? dt / (1000 / 60) : 1;
        camera.panBy(pan.x * frames, pan.y * frames, true);
        applyGesture(active);
        const target = layer?.targetNodeId() ? store.getNode(layer.targetNodeId() ?? "") : null;
        if (target) layer?.setNode(target);
      }
      if (gesture === active && active.started) autoPanFrame = frameRequest(tick);
    };
    autoPanFrame = frameRequest(tick);
  };
  const setDragging = (v: boolean): void => { isDragging = v; wrapperEl.classList.toggle("is-dragging", v); };
  const setResizing = (v: boolean): void => { isResizing = v; wrapperEl.classList.toggle("is-resizing", v); };
  const setConnecting = (v: boolean): void => {
    isConnecting = v; worldEl.classList.toggle("is-connecting", v);
  };
  // preserveDraft hands the ghost edge to the edge-drop menu: the draft stays
  // rendered until the menu commits a node/edge or dismisses (clearConnectDraft).
  const stopGesture = (preserveDraft = false): void => {
    gestureStore.clear(); stopAutoPan(); gesture = null;
    setDragging(false); setResizing(false); setConnecting(false);
    if (!preserveDraft) edgeRenderer.setDraftEdge(null);
    snaps?.clear();
  };
  const cancelHover = (): void => { if (hoverFrame !== 0) frameCancel(hoverFrame); hoverFrame = 0; hoverPoint = null; };
  const setDragClasses = (ids: readonly string[], active: boolean): void => {
    for (const id of ids) nodeRenderer.getNodeElement(id)?.classList.toggle("is-dragging", active);
  };
  const setDuplicate = (active: Gesture, enabled: boolean): void => {
    if (!active.duplicate && enabled) {
      active.duplicate = true;
      const originals = active.originals ?? new Map<string, Rect>();
      store.batch(() => {
        for (const id of active.dragIds ?? []) {
          const o = originals.get(id);
          if (o) store.updateNode(id, { x: o.x, y: o.y });
        }
      }, { recordHistory: false });
      active.proxies = createDuplicateProxies(worldEl, active.dragIds ?? [], originals);
    } else if (active.duplicate && !enabled) {
      active.duplicate = false; removeDuplicateProxies(active.proxies ?? []);
    }
  };
  const commitDuplicate = (active: Gesture): void => {
    const ids = active.dragIds ?? [];
    const selected = commitDuplicateNodes(
      store, ids, active.roots ?? ids, active.originals ?? new Map(), active.lastPositions ?? new Map(), createId,
    );
    selection.clear(); for (const id of selected) selection.add(id); notifySelection();
    removeDuplicateProxies(active.proxies ?? []); setDragClasses(ids, false);
  };
  const applyNodeDrag = (active: Gesture): void => {
    if (!active.started) return;
    const world = toWorld(active.lastClient), originals = active.originals ?? new Map<string, Rect>();
    const ids = active.dragIds ?? [], overrideSnap = snapOverrideHeld(active.lastMods);
    const roots = (active.roots ?? []).map((id) => store.getNode(id)).filter((n): n is CanvasNode => Boolean(n));
    const groupMode = roots.length > 0 && roots.every((n) => n.type === "group");
    const move = computeDragMove({
      originals, ids, dx: world.x - active.startWorld.x, dy: world.y - active.startWorld.y,
      shiftKey: active.lastMods.shiftKey, candidates: snapCandidatesFor(store, new Set(ids), groupMode),
      scale: camera.scale, gridSpacing: camera.gridSpacing(), snapToObjects: snapToObjects && !overrideSnap, snapToGrid: snapToGrid && !overrideSnap,
    });
    snaps?.render(move.guidelines);
    setDuplicate(active, isMac ? active.lastMods.altKey : active.lastMods.ctrlKey);
    active.lastPositions = move.positions;
    if (active.duplicate) { updateDuplicateProxies(active.proxies ?? [], ids, move.positions); return; }
    for (const id of ids) {
      const p = move.positions.get(id);
      if (p) store.updateNode(id, { x: Math.round(p.x), y: Math.round(p.y) });
    }
    const targetId = layer?.targetNodeId();
    if (targetId && ids.includes(targetId)) {
      const target = store.getNode(targetId); if (target) layer?.setNode(target);
    }
  };
  const applyMarquee = (active: Gesture): void => {
    const current = toWorld(active.lastClient), start = active.startWorld;
    const box = {
      minX: Math.min(start.x, current.x), minY: Math.min(start.y, current.y),
      maxX: Math.max(start.x, current.x), maxY: Math.max(start.y, current.y),
    };
    const next = new Set(active.baseSelection ?? []);
    for (const node of store.queryNodes(box)) {
      const hit = node.type === "group" ? bboxContains(box, nodeBBox(node)) : bboxIntersects(box, nodeBBox(node));
      if (!hit) continue;
      if (next.has(node.id)) next.delete(node.id); else next.add(node.id);
    }
    selection.clear(); for (const id of next) selection.add(id); notifySelection();
    const a = toLocalDom(start), b = toLocalDom(current);
    marquee?.show(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  };
  const applyConnectDraft = (active: Gesture): void => {
    const source = store.getNode(active.sourceId ?? ""); if (!source) return;
    const world = toWorld(active.lastClient);
    const target = findConnectionTarget(world, connectionExcludeIds(store.nodes.values(), source.id), camera.scale, store.nodes.values());
    edgeRenderer.setDraftEdge(connectDraft(source, active.sourceSide ?? "right", world, target));
  };
  const applyReconnectDraft = (active: Gesture): void => {
    const edge = active.edgeSnapshot, fixed = store.getNode(active.fixedNodeId ?? ""); if (!edge || !fixed) return;
    const world = toWorld(active.lastClient);
    const target = findConnectionTarget(world, connectionExcludeIds(store.nodes.values(), fixed.id), camera.scale, store.nodes.values());
    edgeRenderer.setDraftEdge(reconnectDraft(edge, active.detachEnd ?? "to", fixed, world, target));
  };
  const applyResize = (active: Gesture): void => {
    const node = store.getNode(active.nodeId ?? ""); if (!active.startRect || !active.dir || !node) return;
    const world = toWorld(active.lastClient), overrideSnap = snapOverrideHeld(active.lastMods);
    const computed = computeResizeRect({ start: active.startRect, direction: active.dir, dx: world.x - active.startWorld.x, dy: world.y - active.startWorld.y, ratioLock: active.lastMods.shiftKey, candidates: snapCandidatesFor(store, new Set([node.id]), node.type === "group"), scale: camera.scale, gridSpacing: camera.gridSpacing(), snapToObjects: snapToObjects && !overrideSnap, snapToGrid: snapToGrid && !overrideSnap });
    snaps?.render(computed.guidelines); store.updateNode(node.id, computed.rect);
    if (layer?.targetNodeId() === node.id) { const next = store.getNode(node.id); if (next) layer.setNode(next); }
  };
  const applyGroupResize = (active: Gesture): void => {
    if (!active.startRect || !active.dir || !active.originals) return;
    const world = toWorld(active.lastClient);
    const rects = computeGroupResize(active.startRect, active.originals, active.dir, world.x - active.startWorld.x, world.y - active.startWorld.y, active.lastMods.shiftKey);
    for (const [id, rect] of rects) store.updateNode(id, rect);
  };
  const applyGesture = (active: Gesture): void => {
    if (active.kind === "node") applyNodeDrag(active);
    else if (active.kind === "marquee") applyMarquee(active);
    else if (active.kind === "connect") applyConnectDraft(active);
    else if (active.kind === "reconnect") applyReconnectDraft(active);
    else if (active.kind === "resize") applyResize(active);
    else if (active.kind === "group-resize") applyGroupResize(active);
  };
  const onGestureMove = (active: Gesture, event: PointerEvent): void => {
    const prev = active.lastClient;
    active.lastClient = pointOf(event); active.lastMods = modsOf(event);
    if (active.kind === "pan") {
      const dx = active.lastClient.x - prev.x, dy = active.lastClient.y - prev.y;
      const totalX = active.lastClient.x - active.startClient.x, totalY = active.lastClient.y - active.startClient.y;
      active.moved = active.moved || Math.abs(totalX) >= 2 || Math.abs(totalY) >= 2;
      if (active.moved) {
        camera.panBy(-dx / camera.scale, -dy / camera.scale, true);
        if (active.button === 2) suppressContextMenu = true;
      }
      return;
    }
    if (!active.started) {
      if (Math.hypot(active.lastClient.x - active.startClient.x, active.lastClient.y - active.startClient.y) < DRAG_THRESHOLD) return;
      active.started = true;
      if (active.kind === "node") {
        const { roots, ids } = collectDragIds(store, selection);
        active.roots = roots; active.dragIds = ids; active.originals = new Map();
        for (const id of ids) {
          const n = store.getNode(id);
          if (n) active.originals.set(id, { x: n.x, y: n.y, width: n.width, height: n.height });
        }
        setDragging(true); setDragClasses(ids, true);
      } else if (active.kind === "marquee") setDragging(true);
      else if (active.kind === "group-resize") setResizing(true);
      else if (active.kind === "connect" || active.kind === "reconnect") setConnecting(true);
      startAutoPan();
    }
    applyGesture(active);
  };
  const cancelActiveGesture = (active: Gesture): void => {
    if (active.kind === "node") {
      if (active.started) for (const [id, o] of active.originals ?? new Map<string, Rect>()) store.updateNode(id, { x: o.x, y: o.y });
      removeDuplicateProxies(active.proxies ?? []); setDragClasses(active.dragIds ?? [], false);
    } else if (active.kind === "resize" && active.nodeId && active.startRect) {
      store.updateNode(active.nodeId, active.startRect);
    } else if (active.kind === "group-resize") {
      for (const [id, o] of active.originals ?? new Map<string, Rect>()) store.updateNode(id, o);
    } else if (active.kind === "marquee") {
      selection.clear(); for (const id of active.baseSelection ?? []) selection.add(id);
      notifySelection(); marquee?.hide();
    }
    stopGesture();
  };
  const finishNodeClick = (active: Gesture): void => {
    const nodeId = active.nodeId ?? "";
    if (active.shiftWasSelected) { if (selection.delete(nodeId)) notifySelection(); }
    else if (active.collapseOnClick) { selection.clear(); selection.add(nodeId); notifySelection(); }
  };
  const finishEdgeClick = (active: Gesture): void => {
    const edgeId = active.edgeId ?? "";
    if (active.shiftWasSelected) { if (selection.delete(edgeId)) notifySelection(); return; }
    if (active.collapseOnClick) { selection.clear(); selection.add(edgeId); notifySelection(); }
    if (active.wasSoleEdge && !readOnly) edgeRenderer.editLabel(edgeId, active.startClient);
  };
  const onGestureUp = (active: Gesture, event: PointerEvent, cancelled: boolean): void => {
    active.lastClient = pointOf(event); active.lastMods = modsOf(event);
    if (active.kind === "pan") { stopGesture(); return; }
    if (!active.started) {
      if (!cancelled) {
        if (active.kind === "node") finishNodeClick(active);
        else if (active.kind === "reconnect") finishEdgeClick(active);
      }
      stopGesture(); return;
    }
    if (cancelled) { cancelActiveGesture(active); return; }
    const world = toWorld(active.lastClient);
    if (active.kind === "node") {
      applyNodeDrag(active);
      if (active.duplicate) commitDuplicate(active);
      else { setDragClasses(active.dragIds ?? [], false); snaps?.clear(); }
      stopGesture(); return;
    }
    if (active.kind === "marquee") { marquee?.hide(); notifySelection(); stopGesture(); return; }
    if (active.kind === "connect") {
      const sourceId = active.sourceId ?? "", sourceSide = active.sourceSide ?? "right";
      const target = findConnectionTarget(world, connectionExcludeIds(store.nodes.values(), sourceId), camera.scale, store.nodes.values());
      if (target) {
        store.addEdge({ id: createId("edge"), fromNode: sourceId, fromSide: sourceSide, toNode: target.node.id, toSide: target.side });
        stopGesture();
      } else {
        applyConnectDraft(active);
        const ghostOwnedByMenu = deps.onEdgeDrop?.(pointOf(event), world, sourceId, sourceSide) === true;
        stopGesture(ghostOwnedByMenu);
      }
      return;
    }
    if (active.kind === "reconnect") {
      const edgeId = active.edgeId ?? "", target = findConnectionTarget(world, connectionExcludeIds(store.nodes.values(), active.fixedNodeId ?? ""), camera.scale, store.nodes.values());
      if (target) {
        store.updateEdge(edgeId, active.detachEnd === "from" ? { fromNode: target.node.id, fromSide: target.side } : { toNode: target.node.id, toSide: target.side });
        store.pushHistory();
      } else { store.removeEdges([edgeId]); if (selection.delete(edgeId)) notifySelection(); }
      stopGesture(); return;
    }
    if (active.kind === "resize" || active.kind === "group-resize") { snaps?.clear(); stopGesture(); }
  };
  const startGesture = (active: Gesture, pointerId: number): void => {
    gestureStore.clear(); stopAutoPan(); gesture = active;
    const same = (event: Event): boolean => ((event as PointerEvent).pointerId ?? 0) === pointerId;
    gestureStore.addEventListener(window, "pointermove", (event: Event) => { if (same(event) && gesture === active) onGestureMove(active, event as PointerEvent); });
    gestureStore.addEventListener(window, "pointerup", (event: Event) => { if (same(event) && gesture === active) onGestureUp(active, event as PointerEvent, false); });
    gestureStore.addEventListener(window, "pointercancel", (event: Event) => { if (same(event) && gesture === active) onGestureUp(active, event as PointerEvent, true); });
  };
  const startNodeGesture = (event: PointerEvent, nodeId?: string): void => {
    if (nodeId && !store.getNode(nodeId)) return;
    const shift = event.shiftKey, wasSelected = nodeId ? selection.has(nodeId) : true;
    if (nodeId) {
      if (shift) { if (!wasSelected) { selection.add(nodeId); notifySelection(); } }
      else if (!wasSelected) { selection.clear(); selection.add(nodeId); notifySelection(); }
    }
    if (readOnly) return;
    const client = pointOf(event);
    startGesture({ kind: "node", pointerId: event.pointerId ?? 0, button: event.button, started: false, moved: false, startClient: client, startWorld: toWorld(client), lastClient: client, lastMods: modsOf(event), nodeId, shiftWasSelected: Boolean(nodeId && shift && wasSelected), collapseOnClick: Boolean(nodeId && !shift && wasSelected && selection.size > 1) }, event.pointerId ?? 0);
  };
  const startEdgeGesture = (event: PointerEvent, edgeId: string): void => {
    const edge = store.getEdge(edgeId); if (!edge) return;
    const shift = event.shiftKey, wasSelected = selection.has(edgeId), wasSole = !shift && selection.size === 1 && wasSelected;
    if (shift) { if (!wasSelected) { selection.add(edgeId); notifySelection(); } }
    else if (!wasSelected) { selection.clear(); selection.add(edgeId); notifySelection(); }
    if (readOnly) return;
    const from = store.getNode(edge.fromNode), to = store.getNode(edge.toNode);
    if (!from || !to) return;
    const fromBox = nodeBBox(from), toBox = nodeBBox(to);
    const fromSide = edge.fromSide ?? inferSide(fromBox, toBox), toSide = edge.toSide ?? inferSide(toBox, fromBox);
    const client = pointOf(event), world = toWorld(client), fromPt = sideMidpoint(fromBox, fromSide), toPt = sideMidpoint(toBox, toSide);
    const detachEnd: "from" | "to" = Math.hypot(world.x - fromPt.x, world.y - fromPt.y) <= Math.hypot(world.x - toPt.x, world.y - toPt.y) ? "from" : "to";
    startGesture({ kind: "reconnect", pointerId: event.pointerId ?? 0, button: event.button, started: false, moved: false, startClient: client, startWorld: world, lastClient: client, lastMods: modsOf(event), edgeId, shiftWasSelected: shift && wasSelected, collapseOnClick: !shift && wasSelected && selection.size > 1, wasSoleEdge: wasSole, detachEnd, fixedNodeId: detachEnd === "from" ? edge.toNode : edge.fromNode, edgeSnapshot: { ...edge, fromSide, toSide } }, event.pointerId ?? 0);
  };
  const startMarqueeGesture = (event: PointerEvent): void => {
    const shift = event.shiftKey, baseSelection = new Set(shift ? selection : []);
    if (!shift && selection.size > 0) { selection.clear(); notifySelection(); }
    const client = pointOf(event);
    startGesture({ kind: "marquee", pointerId: event.pointerId ?? 0, button: event.button, started: false, moved: false, startClient: client, startWorld: toWorld(client), lastClient: client, lastMods: modsOf(event), baseSelection }, event.pointerId ?? 0);
  };
  const resolveHoverNodeId = (world: Point): string | null => {
    const layerId = layer?.targetNodeId() ?? null;
    return layerId && store.getNode(layerId) ? layerId : store.hitTestNode(world, 8 / camera.scale)?.id ?? null;
  };
  const startConnectGesture = (event: PointerEvent, point: HTMLElement): void => {
    if (readOnly) return;
    const side = point.dataset.side as Side | undefined; if (!side) return;
    const client = pointOf(event), world = toWorld(client), sourceId = resolveHoverNodeId(world);
    if (!sourceId) return;
    startGesture({ kind: "connect", pointerId: event.pointerId ?? 0, button: event.button, started: false, moved: false, startClient: client, startWorld: world, lastClient: client, lastMods: modsOf(event), sourceId, sourceSide: side }, event.pointerId ?? 0);
  };
  const startPanGesture = (event: PointerEvent): void => {
    if (event.button === 2) suppressContextMenu = false;
    const client = pointOf(event);
    startGesture({ kind: "pan", pointerId: event.pointerId ?? 0, button: event.button, started: true, moved: false, startClient: client, startWorld: toWorld(client), lastClient: client, lastMods: modsOf(event) }, event.pointerId ?? 0);
    setDragging(true);
  };
  const startResizeGesture = (event: PointerEvent, nodeId: string, direction: ResizeDirection): void => {
    if (readOnly) return;
    const node = store.getNode(nodeId); if (!node) return;
    const client = pointOf(event); setResizing(true);
    startGesture({ kind: "resize", pointerId: event.pointerId ?? 0, button: event.button, started: true, moved: false, startClient: client, startWorld: toWorld(client), lastClient: client, lastMods: modsOf(event), nodeId, dir: direction, startRect: { x: node.x, y: node.y, width: node.width, height: node.height } }, event.pointerId ?? 0);
    startAutoPan();
  };
  const startGroupResizeGesture = (event: PointerEvent, direction: ResizeDirection): void => {
    if (readOnly) return;
    const startRect = selectedGroupRect(store, selection); if (!startRect) return;
    const client = pointOf(event); setResizing(true);
    startGesture({ kind: "group-resize", pointerId: event.pointerId ?? 0, button: event.button, started: true, moved: false, startClient: client, startWorld: toWorld(client), lastClient: client, lastMods: modsOf(event), dir: direction, startRect, originals: captureSelectionRects(store, selection) }, event.pointerId ?? 0);
    startAutoPan();
  };

  const onPointerDown = (event: Event): void => {
    const e = event as PointerEvent, target = asElement(e.target);
    if (!target || isCanvasEditableTarget(e.target) || target.closest(CHROME_SELECTOR)) return;
    if (e.button === 1 || e.button === 2) { e.preventDefault(); startPanGesture(e); return; }
    if (e.button !== 0) return;
    if (spaceHeld || target.closest(".canvas-mover")) { e.preventDefault(); startPanGesture(e); return; }
    if (wrapperEl.tabIndex < 0) wrapperEl.tabIndex = -1;
    wrapperEl.focus({ preventScroll: true });
    const world = toWorld(pointOf(e));
    const point = target.closest<HTMLElement>(".canvas-node-connection-point");
    if (point) { e.preventDefault(); startConnectGesture(e, point); return; }
    const resizer = target.closest<HTMLElement>(".canvas-node-resizer");
    if (resizer) {
      e.preventDefault();
      const direction = resizer.dataset.resize as ResizeDirection | undefined;
      if (direction && resizer.closest(".mod-group-selection")) startGroupResizeGesture(e, direction);
      else if (direction) { const nodeId = resolveHoverNodeId(world); if (nodeId) startResizeGesture(e, nodeId, direction); }
      return;
    }
    const nodeEl = target.closest<HTMLElement>(".canvas-node[data-node-id]");
    if (nodeEl?.dataset.nodeId) { e.preventDefault(); startNodeGesture(e, nodeEl.dataset.nodeId); return; }
    const edgeEl = target.closest<HTMLElement>("[data-edge-id]");
    if (edgeEl && !edgeEl.hasAttribute("data-draft-edge") && edgeEl.dataset.edgeId) { e.preventDefault(); startEdgeGesture(e, edgeEl.dataset.edgeId); return; }
    if (!readOnly && pointInSelectedGroupBounds(store, selection, world)) { e.preventDefault(); startNodeGesture(e); return; }
    e.preventDefault(); startMarqueeGesture(e);
  };
  const onHoverMove = (event: Event): void => {
    const e = event as PointerEvent;
    if (gesture || asElement(e.target)?.closest(".canvas-node-interaction-layer")) return;
    hoverPoint = pointOf(e); if (hoverFrame !== 0) return;
    hoverFrame = frameRequest(() => {
      hoverFrame = 0; const p = hoverPoint; hoverPoint = null;
      if (!p || gesture || destroyed) return;
      const hit = readOnly ? null : store.hitTestNode(toWorld(p), 8 / camera.scale);
      layer?.setNode(hit && selection.has(hit.id) && selectionNodeCount(store, selection) > 1 ? null : hit);
    });
  };
  const onHoverLeave = (): void => { cancelHover(); if (!gesture) layer?.setNode(null); };
  const onWheel = (event: Event): void => {
    const e = event as WheelEvent; e.preventDefault(); const m = measure();
    camera.applyWheel({
      deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, spaceHeld,
      domCenter: { x: e.clientX - (m.left + m.width / 2), y: e.clientY - (m.top + m.height / 2) },
      wheelDeltaY: (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY, isMac,
    });
  };
  const onDoubleClick = (event: MouseEvent): void => {
    const target = asElement(event.target);
    if (!target || isCanvasEditableTarget(event.target) || target.closest(CHROME_SELECTOR)) return;
    const resizer = target.closest<HTMLElement>(".canvas-node-resizer");
    if (resizer) {
      event.preventDefault(); event.stopPropagation();
      const direction = resizer.dataset.resize;
      if (readOnly || resizer.closest(".mod-group-selection") || (direction !== "bottom" && direction !== "right")) return;
      const nodeId = resolveHoverNodeId(toWorld(pointOf(event)));
      if (nodeId) deps.onAutoFitNode?.(nodeId, direction === "bottom" ? "height" : "width");
      return;
    }
    const nodeEl = target.closest<HTMLElement>(".canvas-node[data-node-id]");
    if (nodeEl?.dataset.nodeId) {
      const node = store.getNode(nodeEl.dataset.nodeId); if (!node) return;
      event.preventDefault(); event.stopPropagation();
      if (!readOnly && node.type !== "file") nodeRenderer.startEditing(node.id);
      return;
    }
    if (target.closest("[data-edge-id]")) return;
    event.preventDefault(); event.stopPropagation();
    if (!readOnly) { const at = toWorld(pointOf(event)); if (deps.onAddTextCard) deps.onAddTextCard(at); else store.addNode({ id: createId("node"), type: "text", text: "", x: Math.round(at.x), y: Math.round(at.y), width: 250, height: 60 }); }
  };
  const onContextMenu = (event: MouseEvent): void => {
    const target = asElement(event.target);
    if (!target || target.closest(CHROME_SELECTOR)) return;
    event.preventDefault(); if (suppressContextMenu) { suppressContextMenu = false; return; }
    const anchor = pointOf(event), contextTarget = resolveCanvasContextTarget(store, target, toWorld(anchor));
    if ((contextTarget.kind === "node" || contextTarget.kind === "edge") && !selection.has(contextTarget.id)) {
      selection.clear(); selection.add(contextTarget.id); notifySelection();
    }
    deps.onContextMenu?.(contextTarget, anchor);
  };
  const onKeyDown = (event: Event): void => handleCanvasKeyDown(event as KeyboardEvent, keyboardContext);
  const onKeyUp = (event: Event): void => { handleCanvasKeyUp(event as KeyboardEvent, (held) => { spaceHeld = held; mover?.setActive(held); }); };
  const keyboardContext: KeyboardContext = {
    get readOnly() { return readOnly; }, selection,
    get store() { return store; }, get camera() { return camera; }, get nodeRenderer() { return nodeRenderer; },
    get hasGesture() { return gesture !== null; }, cancelGesture() { if (gesture) cancelActiveGesture(gesture); },
    notifySelection, setSpaceHeld(held) { spaceHeld = held; mover?.setActive(held); },
  };
  const bind = (): void => {
    layer = mountInteractionLayer(worldEl); snaps = mountSnapGuides(worldEl); marquee = mountMarquee(wrapperEl); mover = mountMover(wrapperEl);
    groupSelection = mountGroupSelection(worldEl); bindings.add(store.subscribe(syncGroupSelection));
    wrapperEl.classList.toggle("mod-readonly", readOnly);
    bindings.addEventListener(wrapperEl, "pointerdown", onPointerDown);
    bindings.addEventListener(wrapperEl, "pointermove", onHoverMove);
    bindings.addEventListener(wrapperEl, "pointerleave", onHoverLeave);
    bindings.addEventListener(wrapperEl, "wheel", onWheel, { passive: false });
    bindings.addEventListener(wrapperEl, "dblclick", onDoubleClick, true);
    bindings.addEventListener(wrapperEl, "contextmenu", onContextMenu);
    bindings.addEventListener(wrapperEl, "keydown", onKeyDown);
    bindings.addEventListener(window, "keyup", onKeyUp);
    syncGroupSelection();
  };
  const teardown = (): void => {
    gestureStore.clear(); bindings.clear(); stopAutoPan(); cancelHover(); gesture = null; spaceHeld = false;
    setDragging(false); setResizing(false); setConnecting(false);
    edgeRenderer.setDraftEdge(null);
    layer?.destroy(); snaps?.destroy(); marquee?.destroy(); mover?.destroy(); groupSelection?.destroy();
    layer = snaps = marquee = mover = groupSelection = null;
  };
  const controller: CanvasInteractionController = {
    selection,
    get readonly() { return readOnly; },
    get snapToGrid() { return snapToGrid; }, set snapToGrid(v: boolean) { snapToGrid = v; },
    get snapToObjects() { return snapToObjects; }, set snapToObjects(v: boolean) { snapToObjects = v; },
    get isDragging() { return isDragging; }, get isResizing() { return isResizing; }, get isConnecting() { return isConnecting; },
    attach(nextWrapper, overrides) {
      if (destroyed) return;
      teardown(); deps = { ...deps, ...overrides, wrapperEl: nextWrapper };
      store = deps.store; camera = deps.camera; nodeRenderer = deps.nodeRenderer; edgeRenderer = deps.edgeRenderer;
      wrapperEl = nextWrapper; worldEl = deps.worldEl ?? wrapperEl.querySelector<HTMLElement>(".canvas") ?? wrapperEl;
      bindings = new DisposableStore(); gestureStore = new DisposableStore(); bind();
    },
    setReadonly(value) {
      readOnly = value; wrapperEl.classList.toggle("mod-readonly", value); syncGroupSelection();
      if (value && gesture) cancelActiveGesture(gesture);
    },
    setOptions(options) {
      if (typeof options.snapToGrid === "boolean") snapToGrid = options.snapToGrid;
      if (typeof options.snapToObjects === "boolean") snapToObjects = options.snapToObjects;
      if (typeof options.readOnly === "boolean") controller.setReadonly(options.readOnly);
    },
    syncSelection: syncGroupSelection,
    clearConnectDraft() { edgeRenderer.setDraftEdge(null); },
    destroy() {
      if (destroyed) return;
      destroyed = true; teardown(); wrapperEl.classList.remove("mod-readonly"); edgeRenderer.setDraftEdge(null);
    },
  };
  bind();
  return controller;
}
