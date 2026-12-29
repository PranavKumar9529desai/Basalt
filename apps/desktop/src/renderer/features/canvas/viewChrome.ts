import type { CanvasChromeHost } from "./chrome/chromeHost";
import type { CanvasSelectionState } from "./chrome/selectionMenu";
import type { CanvasCamera } from "./engine/camera";
import { nodeBBox, unionBBox } from "./engine/geometry";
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
  const bbox = unionBBox(boxes);
  let anchor: { x: number; y: number } | null = null;
  if (bbox) {
    const rect = wrapperEl.getBoundingClientRect();
    const width =
      rect.width || camera.viewportWidth || wrapperEl.clientWidth || 0;
    const height =
      rect.height || camera.viewportHeight || wrapperEl.clientHeight || 0;
    const worldX = (bbox.minX + bbox.maxX) / 2;
    const worldY = bbox.minY;
    anchor = {
      x: (worldX - camera.x) * camera.scale + width / 2,
      y: (worldY - camera.y) * camera.scale + height / 2,
    };
  }
  return {
    anchor,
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
