import type { ViewMountContext, VaultChangeBatchView } from "@workspace/app-api";
import {
  mountCanvasChromeHost,
  type CanvasChromeActions,
  type CanvasChromeHost,
} from "./chrome/chromeHost";
import { CanvasCamera } from "./engine/camera";
import { createCanvasInteractions, type CanvasInteractionController } from "./engine/interactions";
import { CanvasSceneStore } from "./engine/sceneStore";
import { setActiveCanvas, clearActiveCanvas, type CanvasCommandHandle } from "./lib/commands";
import { type CanvasFileType } from "./lib/nodeKinds";
import { CanvasEdgeRenderer } from "./render/edgeRenderer";
import { CanvasNodeRenderer } from "./render/nodeRenderer";
import type { CanvasDocument, CanvasEdge, CanvasNode } from "./types";
import { createCanvasActions, type CanvasActions } from "./viewActions";
import { autoFitCanvasNode } from "./viewAutoFit";
import { syncCanvasChrome } from "./viewChrome";
import { createCanvasDom } from "./viewDom";
import { CanvasDocumentSession, subscribeVaultExternalChanges } from "./viewDocument";
import { attachCanvasWindowKeys, observeCanvasSize } from "./viewEnvironment";
import { createCanvasNodeRendererOptions } from "./viewFiles";
import { createCanvasInitialLoad } from "./viewFit";
import { createCanvasMenus } from "./viewMenus";
import { createCanvasPickers } from "./viewPickers";
import { createCanvasTransfer, type CanvasTransfer } from "./viewTransfer";
import type { CanvasNativeViewServices, CanvasPickerPlacement } from "./viewTypes";

export interface CanvasControllerTab {
  readonly path: string;
  readonly line?: number;
  readonly viewState?: unknown;
}

export interface MountCanvasControllerOptions {
  readonly containerEl: HTMLElement;
  readonly ctx: ViewMountContext;
  readonly services: CanvasNativeViewServices;
  readonly tab: CanvasControllerTab;
}

export interface CanvasController {
  readonly wrapperEl: HTMLElement;
  getViewState(): { type: "canvas"; x: number; y: number; zoom: number };
  onShow(): void;
  onHide(): void;
  dispose(): void;
}

export function mountCanvasController(
  options: MountCanvasControllerOptions,
): CanvasController {
  const { containerEl, ctx, services, tab } = options;
  const path = tab.path;
  const leafId = ctx.leaf.id;
  const events = ctx.app.events as
    | {
        on?: (
          topic: "vault:external-changed",
          listener: (batch: VaultChangeBatchView) => void,
        ) => () => void;
      }
    | undefined;
  const endpoints = ctx.app.endpoints;
  const queries = endpoints?.queries;
  const store = new CanvasSceneStore();
  const camera = new CanvasCamera();

  let destroyed = false;
  let visible = true;
  let readOnly = false;
  let suppressPersist = false;
  let idCounter = 0;
  let session: CanvasDocumentSession | null = null;
  let chromeHost: CanvasChromeHost | null = null;
  let actions: CanvasActions | null = null;
  let transfer: CanvasTransfer | null = null;
  let interaction: CanvasInteractionController;
  let nodeRenderer: CanvasNodeRenderer;
  let edgeRenderer: CanvasEdgeRenderer;
  let rafId = 0;
  let lastTime = 0;
  let renderQueued = false;
  let lastCamX = camera.x;
  let lastCamY = camera.y;
  let lastZoom = camera.zoom;
  let storeUnsubscribe: (() => void) | null = null;

  const createId = (prefix: string): string => {
    idCounter += 1;
    return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
  };

  const dom = createCanvasDom(containerEl, {
    onKeepMine: () => {
      void session?.resolveKeepMine().catch((error) => {
        console.error("Canvas keep-mine failed", error);
      });
    },
    onReload: () => {
      void session?.resolveReload().catch((error) => {
        console.error("Canvas reload failed", error);
      });
    },
  });

  const measureViewport = (): void => {
    const rect = dom.wrapperEl.getBoundingClientRect();
    const width = rect.width || dom.wrapperEl.clientWidth || 0;
    const height = rect.height || dom.wrapperEl.clientHeight || 0;
    if (width > 0 || height > 0) camera.setViewportSize(width, height);
  };

  function requestRender(): void {
    if (!destroyed) renderQueued = true;
  }

  function syncChromeNow(): void {
    if (destroyed || !chromeHost) return;
    syncCanvasChrome({
      chrome: chromeHost,
      wrapperEl: dom.wrapperEl,
      store,
      camera,
      selection: interaction.selection,
      readOnly,
      dragging: interaction.isDragging || interaction.isConnecting,
      resizing: interaction.isResizing,
      editing: nodeRenderer.getEditingNodeId() !== null,
      snapToGrid: interaction.snapToGrid,
      snapToObjects: interaction.snapToObjects,
    });
  }

  function renderNow(): boolean {
    if (destroyed) return true;
    const viewport = camera.getViewportBBox();
    const visibleNodes = store.queryNodes(viewport);
    const visibleEdges = store.queryEdges(viewport);
    const dirty = store.flushMoved();
    const dirtySet = new Set<string>([...dirty.nodes, ...dirty.edges]);
    const result = nodeRenderer?.sync(visibleNodes, dirty.nodes, {
      zoom: camera.zoom,
      selectedIds: interaction?.selection,
    });
    edgeRenderer?.sync(
      visibleEdges,
      (id) => store.getNode(id),
      dirtySet,
      interaction?.selection ?? new Set<string>(),
    );
    store.clearDirty();
    syncChromeNow();
    if (result?.hasMoreToAttach) renderQueued = true;
    return !result?.hasMoreToAttach;
  }

  function selectionChanged(): void {
    interaction?.syncSelection(); syncChromeNow();
    requestRender();
  }

  function actionOpenNote(at?: { x: number; y: number }): void {
    if (readOnly) return;
    pickers.openNote(at ? { at: { x: at.x, y: at.y } } : {});
  }

  const pickers = createCanvasPickers(services, {
    onSelectNote: (filePath, target: CanvasPickerPlacement) => {
      actions?.addPickedFile(filePath, undefined, target);
    },
    onSelectAsset: (filePath, badge, target: CanvasPickerPlacement) => {
      const normalized: CanvasFileType =
        badge === "image" || badge === "audio" ? badge : "file";
      actions?.addPickedFile(filePath, normalized, target);
    },
  });

  nodeRenderer = new CanvasNodeRenderer(dom.worldEl, {
    ...createCanvasNodeRendererOptions(services, path, queries, {
      onAutoResize: (nodeId, width, height) => {
        store.batch(
          () => store.updateNode(nodeId, { width, height }),
          { overrideHistory: true },
        );
        requestRender();
      },
      onTextCommit: (nodeId, text) => {
        store.updateNode(nodeId, { text } as Partial<CanvasNode>);
        requestRender();
      },
      onUrlCommit: (nodeId, url) => {
        store.updateNode(nodeId, { url } as Partial<CanvasNode>);
        requestRender();
      },
      onGroupLabelCommit: (nodeId, label) => {
        store.updateNode(nodeId, { label: label || undefined } as Partial<CanvasNode>);
        requestRender();
      },
      onEditingChange: () => syncChromeNow(),
    }),
  });
  edgeRenderer = new CanvasEdgeRenderer(dom.worldEl, {
    onLabelChange: (edgeId, text, commit) => {
      if (!commit) return;
      const label = text.trim() ? text : undefined;
      store.updateEdge(edgeId, { label } as Partial<CanvasEdge>);
      requestRender();
    },
  });

  const menus = createCanvasMenus({
    wrapperEl: dom.wrapperEl,
    chrome: () => chromeHost!,
    actions: () => actions!,
    pickers,
    transfer: () => transfer,
    isReadOnly: () => readOnly,
    openNote: actionOpenNote,
    onSettleConnect: () => interaction?.clearConnectDraft(),
  });

  interaction = createCanvasInteractions({
    wrapperEl: dom.wrapperEl,
    worldEl: dom.worldEl,
    store,
    camera,
    nodeRenderer,
    edgeRenderer,
    readOnly,
    snapToGrid: true,
    snapToObjects: true,
    onSelectionChange: selectionChanged,
    onContextMenu: (target, anchor) => menus.showContext(target, anchor),
    onEdgeDrop: (clientAnchor, flowPos, sourceNodeId, sourceSide) =>
      menus.showEdgeDrop(clientAnchor, flowPos, sourceNodeId, sourceSide),
    onAddTextCard: (at) => actions?.addTextCard(at),
    onAutoFitNode: (nodeId, axis) => {
      if (readOnly) return;
      if (autoFitCanvasNode(store, nodeRenderer, nodeId, axis)) requestRender();
    },
    createId,
  });

  actions = createCanvasActions({
    store,
    camera,
    selection: interaction.selection,
    nodeRenderer,
    edgeRenderer,
    pickers,
    services,
    queries,
    tabPath: path,
    createId,
    isReadOnly: () => readOnly,
    selectionChanged,
    requestRender,
  });

  const chromeActions: CanvasChromeActions = {
    onAddTextCard: (at) => actions?.addTextCard(at),
    onAddNote: (at) => actionOpenNote(at),
    onAddMedia: (at) => actions?.addMedia(at),
    onZoomBy: (delta) => camera.zoomBy(delta),
    onResetZoom: () => camera.resetZoom(),
    onZoomToFit: () => actions?.zoomToFit(),
    onUndo: () => {
      if (readOnly) return;
      if (store.undo()) {
        requestRender();
        syncChromeNow();
      }
    },
    onRedo: () => {
      if (readOnly) return;
      if (store.redo()) {
        requestRender();
        syncChromeNow();
      }
    },
    onToggleReadOnly: () => {
      readOnly = !readOnly;
      interaction.setReadonly(readOnly);
      if (readOnly) {
        nodeRenderer.blurAll();
        edgeRenderer.blurLabels();
      }
      syncChromeNow();
    },
    onSnapToGridChange: (enabled) => {
      interaction.snapToGrid = enabled;
      syncChromeNow();
    },
    onSnapToObjectsChange: (enabled) => {
      interaction.snapToObjects = enabled;
      syncChromeNow();
    },
    onDelete: () => actions?.deleteSelection(),
    onColorChange: (color) => actions?.setSelectionColor(color),
    onZoomToSelection: () => actions?.zoomToSelection(),
    onCreateGroup: () => actions?.groupSelection(),
    onEditNode: (nodeId) => actions?.editNode(nodeId),
    onEditGroupLabel: (nodeId) => {
      if (!readOnly) nodeRenderer.startEditing(nodeId);
    },
    onGroupBackground: (groupId, groupAction) =>
      actions?.setGroupBackground(groupId, groupAction),
    onApplySelectionMode: (mode, scope) =>
      actions?.applySelectionMode(mode, scope),
    onLineDirectionChange: (edgeId, direction) =>
      actions?.setLineDirection(edgeId, direction),
    onEditEdgeLabel: (edgeId) => actions?.editEdgeLabel(edgeId),
    onRemoveEdgeLabel: (edgeId) => actions?.removeEdgeLabel(edgeId),
  };
  chromeHost = mountCanvasChromeHost(dom.wrapperEl, chromeActions);

  const commandHandle: CanvasCommandHandle = {
    scene: store,
    camera,
    groupSelection: () => actions?.groupSelection(),
    deleteSelection: () => actions?.deleteSelection(),
    selectionCount: () => interaction.selection.size,
    nodeSelectionCount: () => {
      let count = 0;
      for (const id of interaction.selection) if (store.getNode(id)) count += 1;
      return count;
    },
    openNotePicker: () => pickers.openNote({}),
    openAssetPicker: () => pickers.openAsset({}),
    addLink: () => actions?.addLink(),
    addGroup: () => actions?.addGroup(),
    resetScene: (doc) => {
      suppressPersist = true;
      try {
        store.load(doc);
      } finally {
        suppressPersist = false;
      }
      requestRender();
      syncChromeNow();
    },
  };

  const initialLoad = createCanvasInitialLoad({
    store,
    camera,
    dom,
    tab,
    queries,
    isDestroyed: () => destroyed,
    renderNow,
    requestRender,
    syncChrome: syncChromeNow,
  });
  measureViewport();
  initialLoad.restore();
  dom.syncCamera(camera);

  function applyDocument(doc: CanvasDocument): void {
    suppressPersist = true;
    try {
      store.load(doc);
    } finally {
      suppressPersist = false;
    }
    initialLoad.onDocumentApplied();
  }

  session = new CanvasDocumentSession({
    path,
    leafId,
    authority: ctx.app.documentAuthority,
    endpoints,
    store,
    subscribeExternal: (handler) =>
      subscribeVaultExternalChanges(events, handler),
    onConflict: (hasConflict) => dom.setConflict(hasConflict),
    onDocumentApplied: (doc) => applyDocument(doc),
    onLoadError: (error) =>
      console.error("Failed to load canvas document", error),
  });

  transfer = createCanvasTransfer({
    wrapperEl: dom.wrapperEl,
    store,
    camera,
    selection: interaction.selection,
    leafId,
    createId,
    endpoints,
    actions,
    isReadOnly: () => readOnly,
    selectionChanged,
    requestRender,
  });

  storeUnsubscribe = store.subscribe(() => {
    if (!suppressPersist && !session?.isApplying) session?.mutated();
    requestRender();
    syncChromeNow();
  });

  const tick = (now: number): void => {
    rafId = 0;
    if (destroyed || !visible) return;
    const dt = lastTime === 0 ? 16 : Math.min(64, Math.max(0, now - lastTime));
    lastTime = now;
    camera.tick(dt);
    const cameraChanged =
      camera.x !== lastCamX ||
      camera.y !== lastCamY ||
      camera.zoom !== lastZoom;
    if (cameraChanged) {
      lastCamX = camera.x;
      lastCamY = camera.y;
      lastZoom = camera.zoom;
      dom.syncCamera(camera);
      renderQueued = true;
      syncChromeNow();
    }
    if (renderQueued) {
      renderQueued = false;
      renderNow();
    }
    if (!destroyed && visible) rafId = requestAnimationFrame(tick);
  };

  const startLoop = (): void => {
    if (rafId !== 0 || destroyed || !visible) return;
    lastTime = 0;
    rafId = requestAnimationFrame(tick);
  };
  const stopLoop = (): void => {
    if (rafId !== 0) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const disconnectResize = observeCanvasSize(dom.wrapperEl, () => {
    if (destroyed) return;
    measureViewport();
    initialLoad.onResize();
  });

  const removeWindowKeys = attachCanvasWindowKeys({
    wrapperEl: dom.wrapperEl,
    flush: () => session?.flush() ?? Promise.resolve(),
    copy: () => transfer?.copy(),
    paste: () => transfer?.paste() ?? Promise.resolve(),
  });

  setActiveCanvas(commandHandle);
  session.load();
  startLoop();

  return {
    wrapperEl: dom.wrapperEl,
    getViewState: () => camera.getState(),
    onShow() {
      if (destroyed || visible) return;
      visible = true;
      setActiveCanvas(commandHandle);
      dom.syncCamera(camera);
      requestRender();
      startLoop();
    },
    onHide() {
      if (destroyed || !visible) return;
      visible = false;
      stopLoop();
      clearActiveCanvas(commandHandle);
      pickers.closeAll();
      menus.dismiss();
    },
    dispose() {
      if (destroyed) return;
      destroyed = true;
      visible = false;
      stopLoop();
      clearActiveCanvas(commandHandle);
      disconnectResize();
      removeWindowKeys();
      storeUnsubscribe?.();
      storeUnsubscribe = null;
      session?.destroy();
      session = null;
      transfer?.destroy();
      transfer = null;
      pickers.destroy();
      menus.dismiss();
      interaction.destroy();
      chromeHost?.destroy();
      chromeHost = null;
      nodeRenderer.destroy();
      edgeRenderer.destroy();
      dom.destroy();
    },
  };
}
