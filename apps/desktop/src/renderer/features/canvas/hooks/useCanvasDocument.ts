import { useCallback, useEffect, useMemo, useRef } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { Edge, ReactFlowInstance } from "@xyflow/react";
import {
  stableDocumentFingerprint,
  type DocumentAuthority,
  type LeafAdapter,
  type ViewTabInfo,
} from "@workspace/app-api";
import { expectSuccess } from "@workspace/platform";
import {
  markCanvasStage,
  notifyCanvasBenchReady,
  runCanvasSpan,
} from "../lib/benchHook";
import type { CanvasViewContextValue } from "../lib/canvasViewContext";
import { mapToCanvasDocument, mapToXYFlow } from "../lib/mapper";
import type { CanvasXYNode } from "../lib/mapper";
import type { CanvasDocument } from "../types";
import { useCanvasDocumentLease } from "./useCanvasDocumentLease";

function authorityOf(viewContext?: CanvasViewContextValue | null): DocumentAuthority {
  const authority = viewContext?.documentAuthority;
  if (!authority) {
    throw new Error("Canvas vendor view requires an injected DocumentAuthority");
  }
  return authority;
}

/** Endpoint tables resolved lazily: callbacks run long after render. */
function queriesOf(viewContext?: CanvasViewContextValue | null) {
  const queries = viewContext?.endpoints?.queries;
  if (!queries) {
    throw new Error("Canvas vendor view requires injected endpoint tables");
  }
  return queries;
}

export interface UseCanvasDocumentOptions {
  tab: ViewTabInfo;
  reactFlowInstance: ReactFlowInstance;
  nodes: CanvasXYNode[];
  nodesRef: MutableRefObject<CanvasXYNode[]>;
  edgesRef: MutableRefObject<Edge[]>;
  setNodes: Dispatch<SetStateAction<CanvasXYNode[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  loadedRef: MutableRefObject<boolean>;
  debounceMs: number;
  viewContext?: CanvasViewContextValue | null;
}

/**
 * The canvas document lease (ADR-0140/44): reads with revision, applies the
 * mapped scene, persists under CAS and handles external changes through the
 * canonical authority. Owns the load gate and the initial ready/fitView
 * announcement so `useCanvasScene` stays about scene verbs.
 */
export function useCanvasDocument({
  tab,
  reactFlowInstance,
  nodes,
  nodesRef,
  edgesRef,
  setNodes,
  setEdges,
  loadedRef,
  debounceMs,
  viewContext,
}: UseCanvasDocumentOptions) {
  const reactFlowRef = useRef(reactFlowInstance);
  reactFlowRef.current = reactFlowInstance;
  const viewContextRef = useRef(viewContext);
  viewContextRef.current = viewContext;
  const authority = authorityOf(viewContext);
  const onFileChanged = viewContext?.onFileChanged;
  const pendingReadyRef = useRef<{ path: string; count: number } | null>(null);
  const readyRafRef = useRef<number | null>(null);
  const appliedOnceRef = useRef(false);

  // Path changed since the previous render: close the load gate until the
  // load for the new path finishes (render-phase, ahead of passive effects).
  const prevPathRef = useRef(tab.path);
  if (prevPathRef.current !== tab.path) {
    prevPathRef.current = tab.path;
    loadedRef.current = false;
    appliedOnceRef.current = false;
  }

  /** Replace the live scene from a loaded document (initial load or reload). */
  const applyDocument = useCallback(
    (doc: CanvasDocument): boolean => {
      const mapped = runCanvasSpan("mapToXYFlow", () => mapToXYFlow(doc));
      markCanvasStage("mapToXYFlow");
      nodesRef.current = mapped.nodes;
      edgesRef.current = mapped.edges;
      setNodes(mapped.nodes);
      setEdges(mapped.edges);
      loadedRef.current = true;
      if (!appliedOnceRef.current) {
        appliedOnceRef.current = true;
        pendingReadyRef.current = {
          path: tab.path,
          count: mapped.nodes.length,
        };
        if (tab.line !== undefined) {
          // A search hit addresses a card by its flattened body line.
          void queriesOf(viewContextRef.current)
            .canvas_anchor({ content: JSON.stringify(doc), line: tab.line })
            .then(expectSuccess)
            .then((anchorId) => {
              if (!anchorId) return;
              if (!mapped.nodes.some((node) => node.id === anchorId)) return;
              reactFlowRef.current.fitView({
                nodes: [{ id: anchorId }],
                padding: 1.5,
                duration: 300,
              });
            })
            .catch(() => undefined);
        }
      }
      return true;
    },
    [tab.path, tab.line, nodesRef, edgesRef, setNodes, setEdges, loadedRef],
  );

  const adapter = useMemo<LeafAdapter<CanvasDocument>>(
    () => ({
      serialize: () => mapToCanvasDocument(nodesRef.current, edgesRef.current),
      load: async () => {
        const { content, rev } = await queriesOf(viewContextRef.current)
          .open_canvas_with_rev({ path: tab.path })
          .then(expectSuccess);
        const doc = runCanvasSpan("JSON.parse", () => JSON.parse(content));
        markCanvasStage("JSON.parse");
        return { doc: doc as CanvasDocument, rev };
      },
      persist: (doc, cas) =>
        queriesOf(viewContextRef.current)
          .save_canvas({
            path: tab.path,
            content: JSON.stringify(doc),
            expected_rev: cas.expected,
            force: cas.force,
          })
          .then(expectSuccess),
      fingerprint: stableDocumentFingerprint,
      apply: (doc) => applyDocument(doc),
    }),
    [applyDocument, nodesRef, edgesRef, tab.path],
  );

  const lease = useCanvasDocumentLease<CanvasDocument>({
    tab,
    authority,
    onFileChanged,
    debounceMs,
    adapter,
  });

  // Commit the initial scene before announcing bench readiness / fitting.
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
    return () => {
      if (readyRafRef.current !== null) {
        cancelAnimationFrame(readyRafRef.current);
        readyRafRef.current = null;
      }
    };
  }, [tab.path, tab.viewState, tab.line, nodes]);

  return lease;
}
