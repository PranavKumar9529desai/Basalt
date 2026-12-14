import {
  useEffect,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import type { Edge, ReactFlowInstance } from "@xyflow/react";
import type { ViewTabInfo } from "@workspace/views";
import { expectSuccess, queries } from "@workspace/platform";
import { isCanvasPath } from "@workspace/ui";
import {
  markCanvasStage,
  notifyCanvasBenchReady,
  runCanvasSpan,
} from "../lib/benchHook";
import { mapToXYFlow, type CanvasXYNode } from "../lib/mapper";

export interface UseCanvasLoaderOptions {
  tab: ViewTabInfo;
  reactFlowInstance: ReactFlowInstance;
  nodes: CanvasXYNode[];
  nodesRef: MutableRefObject<CanvasXYNode[]>;
  edgesRef: MutableRefObject<Edge[]>;
  setNodes: Dispatch<SetStateAction<CanvasXYNode[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  loadedRef: MutableRefObject<boolean>;
  markLoaded: (loadedPath: string) => void;
}

/**
 * Loads a `.canvas` document, keeps `reactFlowInstance` changes from
 * re-triggering IPC reads, and fires benchmark readiness after React commits
 * the loaded nodes (so `CanvasView`'s active handle already exposes them).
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

  useEffect(() => {
    if (!isCanvasPath(tab.path)) return;
    let cancelled = false;
    (async () => {
      try {
        const json: string = await queries
          .open_canvas({ path: tab.path })
          .then(expectSuccess);
        const doc = runCanvasSpan("JSON.parse", () => JSON.parse(json));
        markCanvasStage("JSON.parse");
        const mapped = runCanvasSpan("mapToXYFlow", () => mapToXYFlow(doc));
        markCanvasStage("mapToXYFlow");
        if (cancelled || prevPathRef.current !== tab.path) return;
        nodesRef.current = mapped.nodes;
        edgesRef.current = mapped.edges;
        pendingReadyRef.current = {
          path: tab.path,
          count: mapped.nodes.length,
        };
        setNodes(mapped.nodes);
        setEdges(mapped.edges);
        loadedRef.current = true;
        markLoaded(tab.path);
        // A search hit addresses a card by its flattened body line (`canvas_anchor`).
        if (tab.line === undefined) return;
        const anchorId = await queries
          .canvas_anchor({
            content: json,
            line: tab.line,
          })
          .then(expectSuccess)
          .catch(() => null);
        if (cancelled || prevPathRef.current !== tab.path || !anchorId) return;
        if (!mapped.nodes.some((node) => node.id === anchorId)) return;
        reactFlowRef.current.fitView({
          nodes: [{ id: anchorId }],
          padding: 1.5,
          duration: 300,
        });
      } catch (e) {
        console.error("Failed to load canvas", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    tab.path,
    tab.line,
    markLoaded,
    nodesRef,
    edgesRef,
    setNodes,
    setEdges,
    loadedRef,
  ]);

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
