import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import type { Edge, ReactFlowInstance } from "@xyflow/react";
import type { ViewTabInfo } from "@workspace/views";
import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import { isCanvasPath } from "@workspace/ui";
import {
  markCanvasStage,
  notifyCanvasBenchReady,
  runCanvasSpan,
} from "../lib/benchHook";
import { mapToXYFlow, type CanvasXYNode } from "../lib/mapper";
import type { CanvasDocument } from "../types";

export interface UseCanvasLoaderOptions {
  tab: ViewTabInfo;
  reactFlowInstance: ReactFlowInstance;
  nodes: CanvasXYNode[];
  nodesRef: MutableRefObject<CanvasXYNode[]>;
  edgesRef: MutableRefObject<Edge[]>;
  setNodes: Dispatch<SetStateAction<CanvasXYNode[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  loadedRef: MutableRefObject<boolean>;
  markLoaded: (
    loadedPath: string,
    baselinePayload?: CanvasDocument,
    baselineRev?: string | null,
  ) => void;
  /**
   * Registration point for the document kernel's external-reload
   * callback: invoking it re-reads the current path and replaces the
   * scene. Registration happens in an effect keyed by path.
   */
  reloadRef?: MutableRefObject<(() => Promise<void>) | null>;
}

/**
 * Loads a `.canvas` document, keeps `reactFlowInstance` changes from
 * re-triggering IPC reads, and fires benchmark readiness after React commits
 * the loaded nodes (so `CanvasView`'s active handle already exposes them).
 * External reloads reuse the same read/map/apply path without the
 * bench-readiness and anchor-fit announcements of the initial load.
 */
export function useCanvasLoader({
  tab,
  reactFlowInstance,
  nodes,
  nodesRef,
  edgesRef,
  setNodes,
  setEdges,
  loadedRef,
  markLoaded,
  reloadRef,
}: UseCanvasLoaderOptions): void {
  const reactFlowRef = useRef(reactFlowInstance);
  reactFlowRef.current = reactFlowInstance;
  // Path changed since the previous render: close the load gate until the
  // load for the new path finishes (render-phase, ahead of passive effects).
  const prevPathRef = useRef(tab.path);
  if (prevPathRef.current !== tab.path) {
    prevPathRef.current = tab.path;
    loadedRef.current = false;
  }
  const pendingReadyRef = useRef<{ path: string; count: number } | null>(null);
  const readyRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      pendingReadyRef.current = null;
      if (readyRafRef.current !== null) {
        cancelAnimationFrame(readyRafRef.current);
        readyRafRef.current = null;
      }
    };
  }, [tab.path]);

  const loadForPath = useCallback(
    async (
      path: string,
      options: { announceReady: boolean },
    ): Promise<boolean> => {
      const { content: json, rev } = await getViewEndpoints().queries
        .open_canvas_with_rev({ path })
        .then(expectSuccess);
      const doc = runCanvasSpan("JSON.parse", () => JSON.parse(json));
      markCanvasStage("JSON.parse");
      const mapped = runCanvasSpan("mapToXYFlow", () => mapToXYFlow(doc));
      markCanvasStage("mapToXYFlow");
      if (prevPathRef.current !== path) return false;
      nodesRef.current = mapped.nodes;
      edgesRef.current = mapped.edges;
      if (options.announceReady) {
        pendingReadyRef.current = {
          path,
          count: mapped.nodes.length,
        };
      }
      setNodes(mapped.nodes);
      setEdges(mapped.edges);
      loadedRef.current = true;
      markLoaded(path, doc, rev);
      if (!options.announceReady) return true;
      // A search hit addresses a card by its flattened body line (`canvas_anchor`).
      if (tab.line === undefined) return true;
      const anchorId = await getViewEndpoints().queries
        .canvas_anchor({
          content: json,
          line: tab.line,
        })
        .then(expectSuccess)
        .catch(() => null);
      if (prevPathRef.current !== path || !anchorId) return true;
      if (!mapped.nodes.some((node) => node.id === anchorId)) return true;
      reactFlowRef.current.fitView({
        nodes: [{ id: anchorId }],
        padding: 1.5,
        duration: 300,
      });
      return true;
    },
    [
      tab.line,
      markLoaded,
      nodesRef,
      edgesRef,
      setNodes,
      setEdges,
      loadedRef,
    ],
  );

  useEffect(() => {
    if (!isCanvasPath(tab.path)) return;
    let cancelled = false;
    void (async () => {
      try {
        await loadForPath(tab.path, { announceReady: true });
      } catch (e) {
        if (!cancelled) console.error("Failed to load canvas", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab.path, loadForPath]);

  useEffect(() => {
    if (!reloadRef) return;
    reloadRef.current = async () => {
      await loadForPath(prevPathRef.current, { announceReady: false });
    };
    return () => {
      reloadRef.current = null;
    };
  }, [reloadRef, loadForPath]);

  useEffect(() => {
    const pending = pendingReadyRef.current;
    if (!pending || pending.path !== tab.path || nodes.length < pending.count) {
      return;
    }
    pendingReadyRef.current = null;
    if (readyRafRef.current !== null) {
      cancelAnimationFrame(readyRafRef.current);
    }
    readyRafRef.current = requestAnimationFrame(() => {
      readyRafRef.current = null;
      markCanvasStage("initial mount");
      if (nodes.length > 0 && !tab.viewState && tab.line === undefined) {
        reactFlowRef.current.fitView({ padding: 0.2, duration: 200 });
        markCanvasStage("fitView");
      }
      if (import.meta.env.DEV || __VITE_BENCH__) {
        notifyCanvasBenchReady(pending.path, nodes.length);
      }
    });
  }, [tab.path, tab.viewState, tab.line, nodes]);
}
