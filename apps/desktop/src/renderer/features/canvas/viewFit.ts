import { expectSuccess, type EndpointTables } from "@workspace/platform";
import type { CanvasCamera } from "./engine/camera";
import { nodeBBox, unionBBox } from "./engine/geometry";
import type { CanvasSceneStore } from "./engine/sceneStore";
import { markCanvasStage, notifyCanvasBenchReady } from "./lib/benchHook";
import type { CanvasDom } from "./viewDom";

export interface CanvasInitialLoadDeps {
  readonly store: CanvasSceneStore;
  readonly camera: CanvasCamera;
  readonly dom: CanvasDom;
  readonly tab: {
    readonly path: string;
    readonly line?: number;
    readonly viewState?: unknown;
  };
  readonly queries: EndpointTables["queries"] | undefined;
  readonly isDestroyed: () => boolean;
  readonly renderNow: () => boolean;
  readonly requestRender: () => void;
  readonly syncChrome: () => void;
}

export interface CanvasInitialLoad {
  restore(): void;
  onDocumentApplied(): void;
  onResize(): void;
}

function fitBoundsForAnchor(store: CanvasSceneStore, nodeId: string) {
  const node = store.getNode(nodeId);
  if (!node) return null;
  const box = nodeBBox(node);
  const padX = Math.max(120, (box.maxX - box.minX) * 0.5);
  const padY = Math.max(120, (box.maxY - box.minY) * 0.5);
  return {
    minX: box.minX - padX,
    minY: box.minY - padY,
    maxX: box.maxX + padX,
    maxY: box.maxY + padY,
  };
}

export function createCanvasInitialLoad(
  deps: CanvasInitialLoadDeps,
): CanvasInitialLoad {
  const { store, camera, dom, tab } = deps;
  let restoreAttempted = false;
  let restoredViewport = false;
  let appliedOnce = false;
  let pendingReady: { path: string; count: number } | null = null;

  const restore = (): void => {
    if (restoreAttempted) return;
    if (tab.viewState == null) {
      restoreAttempted = true;
      restoredViewport = false;
      return;
    }
    if (camera.viewportWidth <= 0 || camera.viewportHeight <= 0) return;
    restoreAttempted = true;
    restoredViewport = camera.restoreState(tab.viewState);
    if (restoredViewport) dom.syncCamera(camera);
  };

  const notifyReady = (targetPath: string, count: number): void => {
    const dev = Boolean(
      import.meta.env.DEV ||
        (typeof __VITE_BENCH__ !== "undefined" && __VITE_BENCH__),
    );
    if (dev) notifyCanvasBenchReady(targetPath, count);
  };

  const fitLineAnchor = (): void => {
    if (typeof tab.line !== "number") return;
    const anchorQuery = deps.queries?.canvas_anchor;
    if (typeof anchorQuery !== "function") return;
    void anchorQuery({
      content: JSON.stringify(store.serialize()),
      line: tab.line,
    })
      .then(expectSuccess)
      .then((anchorId) => {
        if (deps.isDestroyed() || !anchorId) return;
        const bbox = fitBoundsForAnchor(store, anchorId);
        if (!bbox) return;
        camera.zoomToBbox(bbox, true);
        dom.syncCamera(camera);
        deps.requestRender();
      })
      .catch(() => undefined);
  };

  const finish = (): void => {
    if (deps.isDestroyed() || !pendingReady) return;
    restore();
    const nodeCount = pendingReady.count;
    const shouldFit =
      nodeCount > 0 && !restoredViewport && tab.line === undefined;
    if (
      shouldFit &&
      (camera.viewportWidth <= 0 || camera.viewportHeight <= 0)
    ) {
      return;
    }
    if (shouldFit) {
      const bbox = unionBBox(Array.from(store.nodes.values(), nodeBBox));
      if (bbox) camera.zoomToBbox(bbox, true);
      dom.syncCamera(camera);
    }
    deps.renderNow();
    if (shouldFit) markCanvasStage("fitView");
    const pending = pendingReady;
    pendingReady = null;
    notifyReady(pending.path, store.nodes.size);
    if (tab.line !== undefined) fitLineAnchor();
  };

  return {
    restore,
    onDocumentApplied() {
      if (deps.isDestroyed()) return;
      if (!appliedOnce) {
        appliedOnce = true;
        markCanvasStage("initial mount");
        pendingReady = { path: tab.path, count: store.nodes.size };
        finish();
      } else {
        deps.requestRender();
        deps.syncChrome();
      }
    },
    onResize() {
      if (deps.isDestroyed()) return;
      restore();
      dom.syncCamera(camera);
      if (pendingReady) finish();
      else deps.requestRender();
    },
  };
}
