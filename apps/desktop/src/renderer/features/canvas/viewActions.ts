import { expectSuccess, type EndpointTables } from "@workspace/platform";
import { dirname } from "@workspace/utils/pure";
import type {
  CanvasGroupBackgroundAction,
  CanvasLineDirection,
} from "./chrome/selectionMenu";
import type { CanvasCamera } from "./engine/camera";
import { nodeBBox, unionBBox, type Point } from "./engine/geometry";
import type { CanvasSceneStore } from "./engine/sceneStore";
import {
  computeSelectionAlignment,
  type SelectionMode,
  type SelectionNode,
} from "./engine/snapping";
import {
  FILE_SIZE,
  GROUP_SIZE,
  LINK_SIZE,
  MIN_NODE_SIZE,
  TEXT_SIZE,
  UNTITLED_GROUP_LABEL,
  createFileNode,
  createGroupNode,
  createLinkNode,
  createTextNode,
  type CanvasFileType,
} from "./lib/nodeKinds";
import type { CanvasEdgeRenderer } from "./render/edgeRenderer";
import type { CanvasNodeRenderer } from "./render/nodeRenderer";
import type { CanvasEdge, CanvasNode, Side } from "./types";
import type { CanvasNativeViewServices, CanvasPickerPlacement } from "./viewTypes";
import type { CanvasPickers } from "./viewPickers";
import { openCanvasFileNode, openCanvasLinkNode } from "./viewFiles";

const GROUP_PADDING = 20;

export interface CanvasActionDeps {
  readonly store: CanvasSceneStore;
  readonly camera: CanvasCamera;
  readonly selection: Set<string>;
  readonly nodeRenderer: CanvasNodeRenderer;
  readonly edgeRenderer: CanvasEdgeRenderer;
  readonly pickers: CanvasPickers;
  readonly services: CanvasNativeViewServices;
  readonly queries: EndpointTables["queries"] | undefined;
  readonly tabPath: string;
  readonly createId: (prefix: string) => string;
  readonly isReadOnly: () => boolean;
  readonly selectionChanged: () => void;
  readonly requestRender: () => void;
}

export interface CanvasActions {
  addTextCard(at?: Point): void;
  addNote(at?: Point): void;
  addMedia(at?: Point): void;
  addLink(at?: Point): void;
  addGroup(at?: Point): void;
  addConnectedText(at: Point, connection: { sourceNodeId: string; sourceSide: Side }): void;
  addPickedFile(
    filePath: string,
    fileType: CanvasFileType | undefined,
    placement: CanvasPickerPlacement,
  ): void;
  deleteSelection(): void;
  deleteEdge(edgeId: string): void;
  groupSelection(): void;
  setSelectionColor(color: string | undefined): void;
  applySelectionMode(mode: SelectionMode, scope: { groupId?: string }): void;
  setGroupBackground(groupId: string, action: CanvasGroupBackgroundAction): void;
  setLineDirection(edgeId: string, direction: CanvasLineDirection): void;
  editEdgeLabel(edgeId: string): void;
  removeEdgeLabel(edgeId: string): void;
  followConnection(edgeId: string): void;
  editNode(nodeId: string): void;
  convertToFile(nodeId: string): void;
  zoomToSelection(): void;
  zoomToFit(): void;
  selectedNodeIds(): string[];
  selectedEdgeIds(): string[];
}

export function clientToWorld(
  wrapperEl: HTMLElement,
  camera: CanvasCamera,
  clientX: number,
  clientY: number,
): Point {
  const rect = wrapperEl.getBoundingClientRect();
  const width = rect.width || camera.viewportWidth || wrapperEl.clientWidth || 0;
  const height = rect.height || camera.viewportHeight || wrapperEl.clientHeight || 0;
  return camera.posFromDom({
    x: clientX - rect.left - width / 2,
    y: clientY - rect.top - height / 2,
  });
}

export function createCanvasActions(deps: CanvasActionDeps): CanvasActions {
  const {
    store, camera, selection, nodeRenderer, edgeRenderer, pickers,
    services, queries, tabPath, createId, isReadOnly,
  } = deps;

  const centerOrigin = (size: { width: number; height: number }, at?: Point): Point => {
    if (at && Number.isFinite(at.x) && Number.isFinite(at.y)) {
      return { x: Math.round(at.x), y: Math.round(at.y) };
    }
    return {
      x: Math.round(camera.x - size.width / 2),
      y: Math.round(camera.y - size.height / 2),
    };
  };

  const selectedNodeIds = (): string[] => {
    const ids: string[] = [];
    for (const id of selection) if (store.getNode(id)) ids.push(id);
    return ids;
  };
  const selectedEdgeIds = (): string[] => {
    const ids: string[] = [];
    for (const id of selection) if (store.getEdge(id)) ids.push(id);
    return ids;
  };

  const connectNewNode = (
    connection: { sourceNodeId: string; sourceSide: Side },
    nodeId: string,
  ): CanvasEdge => ({
    id: createId("edge"),
    fromNode: connection.sourceNodeId,
    fromSide: connection.sourceSide,
    toNode: nodeId,
    toSide: "left",
  });

  const addTextCard = (at?: Point): void => {
    if (isReadOnly()) return;
    const pos = centerOrigin(TEXT_SIZE, at);
    store.addNode(createTextNode(createId("text"), pos.x, pos.y, "", undefined));
    deps.requestRender();
  };

  const addLink = (at?: Point): void => {
    if (isReadOnly()) return;
    const pos = centerOrigin(LINK_SIZE, at);
    store.addNode(createLinkNode(createId("link"), "https://", pos.x, pos.y));
    deps.requestRender();
  };

  const selectAndEditGroup = (id: string): void => {
    selection.clear();
    selection.add(id);
    deps.selectionChanged();
    deps.requestRender();
    nodeRenderer.startEditing(id);
  };

  const addGroup = (at?: Point): void => {
    if (isReadOnly()) return;
    const pos = centerOrigin(GROUP_SIZE, at);
    const id = createId("group");
    store.addNode(
      createGroupNode(
        id,
        UNTITLED_GROUP_LABEL,
        pos.x,
        pos.y,
        GROUP_SIZE.width,
        GROUP_SIZE.height,
      ),
    );
    selectAndEditGroup(id);
  };

  const addConnectedText = (
    at: Point,
    connection: { sourceNodeId: string; sourceSide: Side },
  ): void => {
    if (isReadOnly()) return;
    const pos = centerOrigin(TEXT_SIZE, at);
    const id = createId("text");
    store.batch(() => {
      store.addNode(createTextNode(id, pos.x, pos.y, "", undefined));
      store.addEdge(connectNewNode(connection, id));
    });
    deps.requestRender();
  };

  const addPickedFile = (
    filePath: string,
    fileType: CanvasFileType | undefined,
    placement: CanvasPickerPlacement,
  ): void => {
    if (isReadOnly()) return;
    if (placement.groupBackgroundId) {
      store.updateNode(placement.groupBackgroundId, { background: filePath });
      deps.requestRender();
      return;
    }
    const inferred = fileType ?? "file";
    const size = FILE_SIZE[inferred];
    const origin = placement.at
      ? { x: placement.at.x, y: placement.at.y }
      : centerOrigin(size);
    const id = createId("file");
    const node = createFileNode(id, filePath, origin.x, origin.y, inferred);
    if (placement.connection) {
      store.batch(() => {
        store.addNode(node);
        store.addEdge(connectNewNode(placement.connection!, id));
      });
    } else {
      store.addNode(node);
    }
    deps.requestRender();
  };

  const deleteSelection = (): void => {
    if (isReadOnly()) return;
    const nodeIds = selectedNodeIds();
    const edgeIds = selectedEdgeIds();
    if (nodeIds.length === 0 && edgeIds.length === 0) return;
    store.batch(() => {
      if (nodeIds.length > 0) store.removeNodes(nodeIds);
      if (edgeIds.length > 0) store.removeEdges(edgeIds);
    });
    selection.clear();
    deps.selectionChanged();
    deps.requestRender();
  };

  const deleteEdge = (edgeId: string): void => {
    if (isReadOnly()) return;
    store.removeEdges([edgeId]);
    selection.delete(edgeId);
    deps.selectionChanged();
    deps.requestRender();
  };

  const groupSelection = (): void => {
    if (isReadOnly()) return;
    const nodes = selectedNodeIds()
      .map((id) => store.getNode(id))
      .filter((node): node is CanvasNode => Boolean(node));
    if (nodes.length === 0) return;
    const bbox = unionBBox(nodes.map(nodeBBox));
    if (!bbox) return;
    const width = bbox.maxX - bbox.minX + GROUP_PADDING * 2;
    const height = bbox.maxY - bbox.minY + GROUP_PADDING * 2;
    const id = createId("group");
    store.addNode(
      createGroupNode(
        id,
        UNTITLED_GROUP_LABEL,
        bbox.minX - GROUP_PADDING,
        bbox.minY - GROUP_PADDING,
        width,
        height,
      ),
    );
    selectAndEditGroup(id);
  };

  const setSelectionColor = (color: string | undefined): void => {
    if (isReadOnly()) return;
    const nodeIds = selectedNodeIds();
    const edgeIds = selectedEdgeIds();
    store.batch(() => {
      for (const id of nodeIds) store.updateNode(id, { color } as Partial<CanvasNode>);
      for (const id of edgeIds) store.updateEdge(id, { color } as Partial<CanvasEdge>);
    });
    deps.requestRender();
  };

  const applySelectionMode = (
    mode: SelectionMode,
    scope: { groupId?: string },
  ): void => {
    if (isReadOnly()) return;
    let targetIds: string[];
    let bounds: ReturnType<typeof nodeBBox> | undefined;
    if (scope.groupId) {
      const group = store.getNode(scope.groupId);
      if (!group || group.type !== "group") return;
      bounds = nodeBBox(group);
      targetIds = store
        .getContainingNodes(bounds)
        .filter((node) => node.id !== group.id)
        .map((node) => node.id);
    } else {
      targetIds = selectedNodeIds();
    }
    if (targetIds.length === 0) return;
    const inputs: SelectionNode[] = targetIds
      .map((id) => store.getNode(id))
      .filter((node): node is CanvasNode => Boolean(node))
      .map((node) => ({
        id: node.id,
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      }));
    const aligned = computeSelectionAlignment(
      inputs,
      mode,
      camera.gridSpacing(),
      bounds,
    );
    store.batch(() => {
      for (const next of aligned) {
        const current = store.getNode(next.id);
        if (!current) continue;
        const width = Math.max(MIN_NODE_SIZE.width, Math.round(next.width));
        const height = Math.max(MIN_NODE_SIZE.height, Math.round(next.height));
        const x = Math.round(next.x);
        const y = Math.round(next.y);
        if (
          current.x === x && current.y === y &&
          current.width === width && current.height === height
        ) {
          continue;
        }
        store.updateNode(next.id, { x, y, width, height });
      }
    });
    deps.requestRender();
  };

  const setGroupBackground = (
    groupId: string,
    action: CanvasGroupBackgroundAction,
  ): void => {
    if (isReadOnly()) return;
    const group = store.getNode(groupId);
    if (!group || group.type !== "group") return;
    if (action === "set-background" || action === "replace-background") {
      pickers.openAsset({ groupBackgroundId: groupId });
      return;
    }
    if (action === "remove-background") {
      store.updateNode(groupId, { background: undefined } as Partial<CanvasNode>);
    } else if (action === "style-cover") {
      store.updateNode(groupId, { backgroundStyle: "cover" });
    } else if (action === "style-ratio") {
      store.updateNode(groupId, { backgroundStyle: "ratio" });
    } else if (action === "style-repeat") {
      store.updateNode(groupId, { backgroundStyle: "repeat" });
    }
    deps.requestRender();
  };

  const setLineDirection = (
    edgeId: string,
    direction: CanvasLineDirection,
  ): void => {
    if (isReadOnly() || !store.getEdge(edgeId)) return;
    if (direction === "none-none") {
      store.updateEdge(edgeId, { fromEnd: "none", toEnd: "none" });
    } else if (direction === "arrow-arrow") {
      store.updateEdge(edgeId, { fromEnd: "arrow", toEnd: "arrow" });
    } else {
      store.updateEdge(edgeId, { fromEnd: "none", toEnd: "arrow" });
    }
    deps.requestRender();
  };

  const editEdgeLabel = (edgeId: string): void => {
    if (isReadOnly()) return;
    edgeRenderer.editLabel(edgeId);
  };

  const removeEdgeLabel = (edgeId: string): void => {
    if (isReadOnly()) return;
    store.updateEdge(edgeId, { label: undefined } as Partial<CanvasEdge>);
    deps.requestRender();
  };

  const followConnection = (edgeId: string): void => {
    const edge = store.getEdge(edgeId);
    if (!edge) return;
    const target = store.getNode(edge.toNode) ?? store.getNode(edge.fromNode);
    if (!target) return;
    if (target.type === "file") openCanvasFileNode(target, services, tabPath);
    else if (target.type === "link") openCanvasLinkNode(target);
  };

  const editNode = (nodeId: string): void => {
    if (isReadOnly()) return;
    const node = store.getNode(nodeId);
    if (!node || node.type === "file") return;
    nodeRenderer.startEditing(nodeId);
  };

  const convertToFile = (nodeId: string): void => {
    if (isReadOnly()) return;
    const node = store.getNode(nodeId);
    if (!node || node.type !== "text" || !queries) return;
    const parent = dirname(tabPath) || null;
    void (async () => {
      try {
        const created = await queries
          .create_note({ name: "Untitled", parent })
          .then(expectSuccess);
        await queries
          .save_note({ path: created.path, content: node.text })
          .then(expectSuccess);
        const edges = store.getEdgesForNode(nodeId);
        store.batch(() => {
          store.removeNodes([nodeId]);
          store.addNode({
            id: nodeId,
            type: "file",
            file: created.path,
            x: node.x,
            y: node.y,
            width: Math.max(node.width, FILE_SIZE.file.width),
            height: Math.max(node.height, FILE_SIZE.file.height),
            ...(node.color !== undefined ? { color: node.color } : {}),
          });
          for (const edge of edges) store.addEdge(edge);
        });
        deps.requestRender();
      } catch (error) {
        console.error("Canvas convert to file failed", error);
        services.showNotice?.("Could not convert card to file");
      }
    })();
  };

  const zoomToSelection = (): void => {
    const boxes = [];
    for (const id of selection) {
      const node = store.getNode(id);
      if (node) {
        boxes.push(nodeBBox(node));
        continue;
      }
      const edge = store.getEdge(id);
      if (!edge) continue;
      const from = store.getNode(edge.fromNode);
      const to = store.getNode(edge.toNode);
      if (from) boxes.push(nodeBBox(from));
      if (to) boxes.push(nodeBBox(to));
    }
    const bbox = unionBBox(boxes);
    if (bbox) camera.zoomToBbox(bbox);
  };

  const zoomToFit = (): void => {
    const bbox = unionBBox(Array.from(store.nodes.values(), nodeBBox));
    if (bbox) camera.zoomToBbox(bbox);
  };

  return {
    addTextCard,
    addNote: (at) => {
      if (isReadOnly()) return;
      pickers.openNote(at ? { at: centerOrigin(FILE_SIZE.file, at) } : {});
    },
    addMedia: (at) => {
      if (isReadOnly()) return;
      pickers.openAsset(at ? { at: centerOrigin(FILE_SIZE.file, at) } : {});
    },
    addLink,
    addGroup,
    addConnectedText,
    addPickedFile,
    deleteSelection,
    deleteEdge,
    groupSelection,
    setSelectionColor,
    applySelectionMode,
    setGroupBackground,
    setLineDirection,
    editEdgeLabel,
    removeEdgeLabel,
    followConnection,
    editNode,
    convertToFile,
    zoomToSelection,
    zoomToFit,
    selectedNodeIds,
    selectedEdgeIds,
  };
}
