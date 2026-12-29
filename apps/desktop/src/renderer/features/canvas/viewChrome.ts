import type { CanvasChromeHost } from "./chrome/chromeHost";
import type { CanvasSelectionState } from "./chrome/selectionMenu";
import type { CanvasCamera } from "./engine/camera";
import {
  computeEdgeBezier,
  inferSide,
  nodeBBox,
  sideMidpoint,
  unionBBox,
} from "./engine/geometry";
import type { CanvasSceneStore } from "./engine/sceneStore";

export interface CanvasChromeSyncInput {
  readonly chrome: CanvasChromeHost;
  readonly wrapperEl: HTMLElement;
  readonly store: CanvasSceneStore;
  readonly camera: CanvasCamera;
  readonly selection: ReadonlySet<string>;
  readonly readOnly: boolean;
  readonly dragging: boolean;
  readonly resizing: boolean;
  readonly editing: boolean;
  readonly snapToGrid: boolean;
  readonly snapToObjects: boolean;
}

export function computeCanvasSelectionState(
  input: CanvasChromeSyncInput,
): CanvasSelectionState {
  const { store, camera, selection, wrapperEl } = input;
  const nodes: Array<CanvasSelectionState["nodes"][number]> = [];
  const edges: Array<CanvasSelectionState["edges"][number]> = [];
  const boxes = [];
  for (const id of selection) {
    const node = store.getNode(id);
    if (node) {
      boxes.push(nodeBBox(node));
      nodes.push({
        id: node.id,
        type: node.type,
        color: node.color,
        label: node.type === "group" ? node.label : undefined,
        background: node.type === "group" ? node.background : undefined,
        backgroundStyle:
          node.type === "group" ? node.backgroundStyle : undefined,
        editable: node.type !== "file",
      });
      continue;
    }
    const edge = store.getEdge(id);
    if (!edge) continue;
    edges.push({
      id: edge.id,
      color: edge.color,
      label: edge.label,
      fromEnd: edge.fromEnd,
      toEnd: edge.toEnd,
    });
    const from = store.getNode(edge.fromNode);
    const to = store.getNode(edge.toNode);
    if (from) boxes.push(nodeBBox(from));
    if (to) boxes.push(nodeBBox(to));
  }
  let worldAnchor: { x: number; y: number } | null = null;
  if (edges.length === 1 && nodes.length === 0) {
    const edge = store.getEdge(edges[0]!.id);
    const from = edge ? store.getNode(edge.fromNode) : undefined;
    const to = edge ? store.getNode(edge.toNode) : undefined;
    if (edge && from && to) {
      const fromBox = nodeBBox(from);
      const toBox = nodeBBox(to);
      const fromSide = edge.fromSide ?? inferSide(fromBox, toBox);
      const toSide = edge.toSide ?? inferSide(toBox, fromBox);
      const center = computeEdgeBezier(
        sideMidpoint(fromBox, fromSide),
        fromSide,
        sideMidpoint(toBox, toSide),
        toSide,
        edge.fromEnd ?? "none",
        edge.toEnd ?? "arrow",
      ).center;
      worldAnchor = { x: center.x, y: center.y - 20 / camera.scale };
    }
  } else {
    const bbox = unionBBox(boxes);
    if (bbox) {
      worldAnchor = {
        x: (bbox.minX + bbox.maxX) / 2,
        y: bbox.minY,
      };
    }
  }
  let anchor: { x: number; y: number } | null = null;
  let selectionRect: { left: number; right: number; top: number; bottom: number } | null = null;
  const wrapperRect = wrapperEl.getBoundingClientRect();
  const viewWidth =
    wrapperRect.width || camera.viewportWidth || wrapperEl.clientWidth || 0;
  const viewHeight =
    wrapperRect.height || camera.viewportHeight || wrapperEl.clientHeight || 0;
  if (worldAnchor) {
    anchor = {
      x: (worldAnchor.x - camera.x) * camera.scale + viewWidth / 2,
      y: (worldAnchor.y - camera.y) * camera.scale + viewHeight / 2,
    };
  }
  const bbox = nodes.length > 0 ? unionBBox(boxes) : null;
  if (bbox) {
    selectionRect = {
      left: (bbox.minX - camera.x) * camera.scale + viewWidth / 2,
      right: (bbox.maxX - camera.x) * camera.scale + viewWidth / 2,
      top: (bbox.minY - camera.y) * camera.scale + viewHeight / 2,
      bottom: (bbox.maxY - camera.y) * camera.scale + viewHeight / 2,
    };
  }
  return {
    anchor,
    selectionRect,
    nodes,
    edges,
    readOnly: input.readOnly,
    dragging: input.dragging,
    resizing: input.resizing,
    editing: input.editing,
  };
}

export function syncCanvasChrome(input: CanvasChromeSyncInput): void {
  const selection = computeCanvasSelectionState(input);
  input.chrome.sync({
    readOnly: input.readOnly,
    canUndo: input.store.canUndo,
    canRedo: input.store.canRedo,
    zoom: input.camera.zoom,
    snapToGrid: input.snapToGrid,
    snapToObjects: input.snapToObjects,
    selection,
  });
}
