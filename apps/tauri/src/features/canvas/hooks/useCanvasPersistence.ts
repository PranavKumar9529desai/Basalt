import { useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Edge, ReactFlowInstance } from "@xyflow/react";
import type { LeafProps } from "@workspace/views";
import { useDebouncedDocument } from "@workspace/views";
import {
  mapToCanvasDocument,
  mapToXYFlow,
  type CanvasXYNode,
} from "../lib/mapper";
import { isCanvasPath } from "@workspace/ui";

export interface UseCanvasPersistenceOptions {
  tab: LeafProps["tab"];
  reactFlowInstance: ReactFlowInstance;
}

/**
 * Canvas load + autosave — the policy lives in `useDebouncedDocument`
 * (ADR-035); this hook supplies only the canvas-shaped callbacks: how the
 * scene is read from the xyflow refs and how it is persisted.
 */
export function useCanvasPersistence({
  tab,
  reactFlowInstance,
}: UseCanvasPersistenceOptions) {
  const nodesRef = useRef<CanvasXYNode[]>([]);
  const edgesRef = useRef<Edge[]>([]);

  const { markLoaded, saveNow, triggerSave } = useDebouncedDocument({
    tab,
    debounceMs: 500,
    serialize: () => mapToCanvasDocument(nodesRef.current, edgesRef.current),
    persist: (doc) =>
      invoke("save_canvas", { path: tab.path, content: JSON.stringify(doc) }),
  });
  const saveCanvasNow = saveNow;

  const loadCanvas = useCallback(async () => {
    if (!isCanvasPath(tab.path)) return;
    try {
      const json: string = await invoke("open_canvas", { path: tab.path });
      const doc = JSON.parse(json);
      const { nodes: xyNodes, edges: xyEdges } = mapToXYFlow(doc);
      nodesRef.current = xyNodes;
      edgesRef.current = xyEdges;
      markLoaded();

      if (xyNodes.length > 0) {
        requestAnimationFrame(() => {
          reactFlowInstance.fitView({ padding: 0.2, duration: 200 });
        });
      }
      return { nodes: xyNodes, edges: xyEdges };
    } catch (e) {
      console.error("Failed to load canvas", e);
    }
  }, [tab.path, reactFlowInstance, markLoaded]);

  return {
    saveCanvasNow,
    triggerSave,
    loadCanvas,
    nodesRef,
    edgesRef,
  };
}