// The canvas scene — one hook owning all canvas state, refs, and the save
// funnel (`apply`), plus every scene verb. Replaces useCanvasState,
// useCanvasPersistence, useCanvasGuidelines, useCanvasSelection, and the
// state plumbing spread across CanvasView.
//
// The funnel (`apply`) is the ONLY writer of the nodes/edges refs, so
// factories never hold stale state; the SaveMode parameter classifies each
// mutation (now / debounced / none). The load gate swallows mutations until
// the persisted document has been loaded, so a slow load can't be clobbered
// by pre-load ReactFlow events.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyEdgeChanges,
  applyNodeChanges,
  type Edge,
  type EdgeChange,
  type NodeChange,
  type ReactFlowInstance,
} from "@xyflow/react";
import type { LeafTabInfo } from "@workspace/views";
import { invoke } from "@tauri-apps/api/core";
import { isCanvasPath } from "@workspace/ui";
import { useDebouncedDocument } from "@workspace/views";
import { createGhostHandlers } from "../lib/connections";
import { createNodeCreators } from "../lib/createNodes";
import { createCanvasClipboard, routeExternalContent } from "../lib/clipboard";
import {
  applySnapChanges,
  shouldTriggerSave,
  syncDimensions,
} from "../lib/nodeChanges";
import { mapToCanvasDocument, mapToXYFlow } from "../lib/mapper";
import type { CanvasXYNode } from "../lib/mapper";
import { EMPTY_GUIDELINES, type GuidelinesState } from "../lib/guidelines";
import { kindByDocumentType, type CanvasNodeType } from "../lib/nodeKinds";
import type { CanvasScene, SaveMode, SceneCore } from "../lib/scene";
import { registerCanvasFileDrop } from "../lib/canvasDrop";

export interface UseCanvasSceneOptions {
  tab: LeafTabInfo;
  paneId: string;
  reactFlowInstance: ReactFlowInstance;
  debounceMs?: number;
}

/** Resolve a node's rendered size: measured → style → 250×140 default. */
function resolveSize(n: CanvasXYNode): { width: number; height: number } {
  const styleWidth =
    typeof n.style?.width === "number"
      ? n.style.width
      : parseInt(String(n.style?.width), 10);
  const styleHeight =
    typeof n.style?.height === "number"
      ? n.style.height
      : parseInt(String(n.style?.height), 10);
  return {
    width:
      n.measured?.width ??
      (Number.isFinite(styleWidth) && styleWidth > 0 ? styleWidth : 250),
    height:
      n.measured?.height ??
      (Number.isFinite(styleHeight) && styleHeight > 0 ? styleHeight : 140),
  };
}

export function useCanvasScene({
  tab,
  paneId,
  reactFlowInstance,
  debounceMs = 500,
}: UseCanvasSceneOptions): CanvasScene {
  // state + refs (refs are the source of truth for factories)
  const [nodes, setNodes] = useState<CanvasXYNode[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [guidelines, setGuidelines] =
    useState<GuidelinesState>(EMPTY_GUIDELINES);
  const nodesRef = useRef<CanvasXYNode[]>([]);
  const edgesRef = useRef<Edge[]>([]);
  const connectingNodeRef = useRef<{
    nodeId: string;
    handleId: string | null;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const loadedRef = useRef(false);
  const sceneRef = useRef<CanvasScene | null>(null);

  // persistence kernel (ADR-046: load gate + debounced saves)
  const { markLoaded, saveNow, triggerSave } = useDebouncedDocument({
    tab,
    debounceMs,
    serialize: () => mapToCanvasDocument(nodesRef.current, edgesRef.current),
    persist: (doc) =>
      invoke("save_canvas", { path: tab.path, content: JSON.stringify(doc) }),
  });

  // THE funnel: only writer of refs + state, save via SaveMode
  const apply = useCallback(
    (
      nodeUpdate:
        | CanvasXYNode[]
        | ((n: CanvasXYNode[]) => CanvasXYNode[])
        | null,
      edgeUpdate: Edge[] | ((e: Edge[]) => Edge[]) | null,
      save: SaveMode = "none",
    ) => {
      if (!loadedRef.current) return;
      if (nodeUpdate) {
        const next =
          typeof nodeUpdate === "function"
            ? nodeUpdate(nodesRef.current)
            : nodeUpdate;
        nodesRef.current = next;
        setNodes(next);
      }
      if (edgeUpdate) {
        const next =
          typeof edgeUpdate === "function"
            ? edgeUpdate(edgesRef.current)
            : edgeUpdate;
        edgesRef.current = next;
        setEdges(next);
      }
      if (save === "now") {
        void saveNow();
      } else if (save === "debounced") {
        triggerSave();
      }
    },
    [saveNow, triggerSave],
  );

  // load: populate once; anything before this is swallowed
  useEffect(() => {
    if (!isCanvasPath(tab.path)) return;
    let cancelled = false;
    (async () => {
      try {
        const json: string = await invoke("open_canvas", { path: tab.path });
        const doc = JSON.parse(json);
        const mapped = mapToXYFlow(doc);
        if (cancelled) return;
        nodesRef.current = mapped.nodes;
        edgesRef.current = mapped.edges;
        setNodes(mapped.nodes);
        setEdges(mapped.edges);
        loadedRef.current = true;
        markLoaded();
        if (mapped.nodes.length > 0) {
          requestAnimationFrame(() =>
            reactFlowInstance.fitView({ padding: 0.2, duration: 200 }),
          );
        }
      } catch (e) {
        console.error("Failed to load canvas", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab.path, reactFlowInstance, markLoaded]);

  // read verbs
  const selectionCount = useCallback(
    () => (nodesRef.current ?? []).filter((n) => n.selected).length,
    [],
  );
  const selection = useMemo(
    () => new Set(nodes.filter((n) => n.selected).map((n) => n.id)),
    [nodes],
  );

  // structural verbs (save "now")
  const addNode = useCallback(
    (
      kind: CanvasNodeType,
      at?: { x: number; y: number },
      opts?: Record<string, unknown>,
    ) => {
      const def = kindByDocumentType(kind);
      if (!def) return;
      const center = reactFlowInstance.screenToFlowPosition({
        x: window.innerWidth / 2,
        y: window.innerHeight / 2,
      });
      const resolvedCenter = {
        x: Number.isFinite(center.x) ? Math.round(center.x) : 0,
        y: Number.isFinite(center.y) ? Math.round(center.y) : 0,
      };
      const pos = {
        x:
          at && typeof at.x === "number" && Number.isFinite(at.x)
            ? Math.round(at.x)
            : resolvedCenter.x,
        y:
          at && typeof at.y === "number" && Number.isFinite(at.y)
            ? Math.round(at.y)
            : resolvedCenter.y,
      };
      const node = def.create(pos, opts);
      apply((nds) => [...nds, node], null, "now");
    },
    [apply, reactFlowInstance],
  );

  const addNodes = useCallback(
    (xyNodes: CanvasXYNode[], xyEdges?: Edge[]) => {
      const normalizedNodes = xyNodes.map((n) => {
        const w =
          n.width ??
          (typeof n.style?.width === "number" ? n.style.width : 250);
        const h =
          n.height ??
          (typeof n.style?.height === "number" ? n.style.height : 140);
        return {
          ...n,
          width: w,
          height: h,
          initialWidth: n.initialWidth ?? w,
          initialHeight: n.initialHeight ?? h,
        };
      });
      apply(
        (nds) => [...nds, ...normalizedNodes],
        (eds) => [...eds, ...(xyEdges ?? [])],
        "debounced",
      );
    },
    [apply],
  );
  const resetNodes = useCallback(
    (xyNodes: CanvasXYNode[], xyEdges?: Edge[]) => {
      const normalizedNodes = xyNodes.map((n) => {
        const w =
          n.width ??
          (typeof n.style?.width === "number" ? n.style.width : 250);
        const h =
          n.height ??
          (typeof n.style?.height === "number" ? n.style.height : 140);
        return {
          ...n,
          width: w,
          height: h,
          initialWidth: n.initialWidth ?? w,
          initialHeight: n.initialHeight ?? h,
        };
      });
      apply(
        () => normalizedNodes,
        () => xyEdges ?? [],
        "none",
      );
    },
    [apply],
  );

  const addEdges = useCallback(
    (newEdges: Edge[]) => {
      apply(null, (eds) => [...eds, ...newEdges], "now");
    },
    [apply],
  );

  const removeNodes = useCallback(
    (ids: Iterable<string>) => {
      const idSet = new Set(ids);
      apply(
        (nds) => nds.filter((n) => !idSet.has(n.id)),
        (eds) =>
          eds.filter((e) => !idSet.has(e.source) && !idSet.has(e.target)),
        "now",
      );
    },
    [apply],
  );

  const deleteSelection = useCallback(() => {
    apply(
      (nds) => nds.filter((n) => !n.selected),
      (eds) =>
        eds.filter(
          (e) =>
            !e.selected &&
            (nodesRef.current ?? []).some((n) => n.id === e.source) &&
            (nodesRef.current ?? []).some((n) => n.id === e.target),
        ),
      "now",
    );
  }, [apply]);

  const groupSelection = useCallback(() => {
    apply(
      (nds) => {
        const selected = nds.filter((n) => n.selected);
        if (selected.length === 0) return nds;
        const left = Math.min(...selected.map((n) => n.position.x));
        const top = Math.min(...selected.map((n) => n.position.y));
        const right = Math.max(
          ...selected.map((n) => n.position.x + resolveSize(n).width),
        );
        const bottom = Math.max(
          ...selected.map((n) => n.position.y + resolveSize(n).height),
        );
        const PADDING = 24;
        const width = Math.max(120, right - left + PADDING * 2);
        const height = Math.max(80, bottom - top + PADDING * 2);
        return [
          ...nds,
          {
            id: `group-${Date.now()}`,
            type: "canvasGroup" as const,
            position: { x: left - PADDING, y: top - PADDING },
            width,
            height,
            initialWidth: width,
            initialHeight: height,
            style: {
              width,
              height,
              zIndex: -1,
            },
            data: { label: "Group" },
          },
        ];
      },
      null,
      "now",
    );
  }, [apply]);

  // in-place edits (save "debounced")
  const updateNodeData = useCallback(
    (id: string, patch: Record<string, unknown>) => {
      apply(
        (nds) =>
          nds.map((n) =>
            n.id === id ? { ...n, data: { ...n.data, ...patch } } : n,
          ),
        null,
        "debounced",
      );
    },
    [apply],
  );

  // ghost lifecycle (transient: save "none" until committed)
  const addTransient = useCallback(
    (xyNodes: CanvasXYNode[], xyEdges?: Edge[]) => {
      apply(
        (nds) => [...nds.filter((n) => !n.id.startsWith("ghost-")), ...xyNodes],
        (eds) => [
          ...eds.filter((e) => !e.id.startsWith("ghost-")),
          ...(xyEdges ?? []),
        ],
        "none",
      );
    },
    [apply],
  );

  const commitGhost = useCallback(
    (replacement: { nodes: CanvasXYNode[]; edges: Edge[] }) => {
      apply(
        (nds) => [
          ...nds.filter((n) => !n.id.startsWith("ghost-")),
          ...replacement.nodes,
        ],
        (eds) => [
          ...eds.filter((e) => !e.id.startsWith("ghost-")),
          ...replacement.edges,
        ],
        "now",
      );
    },
    [apply],
  );

  const clearGhost = useCallback(() => {
    apply(
      (nds) => nds.filter((n) => !n.id.startsWith("ghost-")),
      (eds) => eds.filter((e) => !e.id.startsWith("ghost-")),
      "none",
    );
  }, [apply]);

  // ReactFlow delta pipeline
  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      apply(
        (nds) => {
          const {
            nextChanges,
            hasSnapChange,
            guidelines: nextGuidelines,
          } = applySnapChanges(changes, nds);
          if (nextGuidelines) setGuidelines(nextGuidelines);
          if (
            !hasSnapChange &&
            changes.some((c) => c.type === "position" && !c.dragging)
          ) {
            setGuidelines(EMPTY_GUIDELINES);
          }
          const nextNodes = applyNodeChanges(
            nextChanges,
            nds,
          ) as CanvasXYNode[];
          syncDimensions(nextNodes, changes);
          return nextNodes;
        },
        null,
        shouldTriggerSave(changes) ? "debounced" : "none",
      );
    },
    [apply],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      apply(
        null,
        (eds) => applyEdgeChanges(changes, eds),
        changes.some((c) => c.type !== "select") ? "debounced" : "none",
      );
    },
    [apply],
  );

  // composed factories (identity-stable; core is stable verbs)
  const core = useMemo<SceneCore>(
    () => ({
      reactFlowInstance,
      addNode,
      addNodes,
      resetNodes,
      addEdges,
      removeNodes,
      addTransient,
      commitGhost,
      clearGhost,
      updateNodeData,
      deleteSelection,
      groupSelection,
      saveNow,
    }),
    [
      reactFlowInstance,
      addNodes,
      addNode,
      resetNodes,
      addEdges,
      removeNodes,
      addTransient,
      commitGhost,
      clearGhost,
      updateNodeData,
      deleteSelection,
      groupSelection,
      saveNow,
    ],
  );

  const connect = useMemo(
    () => createGhostHandlers({ scene: core, connectingNodeRef }),
    [core, connectingNodeRef],
  );
  const creators = useMemo(
    () => createNodeCreators({ scene: core, tab }),
    [core, tab],
  );
  useEffect(() => {
    const dom = containerRef.current;
    if (!dom) return;
    return registerCanvasFileDrop(paneId, dom, ({ x, y, filePath }) => {
      void routeExternalContent([{ kind: "path", path: filePath }], {
        scene: core,
        tab,
        at: reactFlowInstance.screenToFlowPosition({ x, y }),
      });
    });
  }, [paneId, reactFlowInstance, tab, core]);

  const clipboard = useMemo(
    () => createCanvasClipboard({ sceneRef, tab }),
    [tab],
  );

  // assemble the scene (fresh every render: nodes/edges change)
  const scene: CanvasScene = {
    nodes,
    edges,
    guidelines,
    selection,
    containerRef,
    reactFlowInstance,
    addNode,
    addNodes,
    resetNodes,
    addEdges,
    removeNodes,
    addTransient,
    commitGhost,
    clearGhost,
    updateNodeData,
    deleteSelection,
    groupSelection,
    saveNow,
    onNodesChange,
    onEdgesChange,
    connect,
    creators,
    clipboard,
    selectionCount,
  };
  sceneRef.current = scene;

  return scene;
}
