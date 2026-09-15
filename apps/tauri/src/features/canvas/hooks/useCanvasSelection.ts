import { useCallback } from "react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { Edge } from "@xyflow/react";
import type { CanvasXYNode } from "../lib/mapper";

export interface UseCanvasSelectionOptions {
  setNodes: Dispatch<SetStateAction<CanvasXYNode[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  nodesRef: RefObject<CanvasXYNode[]>;
  edgesRef: RefObject<Edge[]>;
  saveCanvasNow: () => void;
}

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
    width: n.measured?.width ?? (Number.isFinite(styleWidth) && styleWidth > 0 ? styleWidth : 250),
    height:
      n.measured?.height ??
      (Number.isFinite(styleHeight) && styleHeight > 0 ? styleHeight : 140),
  };
}

export function useCanvasSelection({
  setNodes,
  setEdges,
  nodesRef,
  edgesRef,
  saveCanvasNow,
}: UseCanvasSelectionOptions) {
  const handleDeleteSelection = useCallback(() => {
    setNodes((nds) => {
      const nextNds = nds.filter((n) => !n.selected);
      nodesRef.current = nextNds;
      setEdges((eds) => {
        const nextEds = eds.filter(
          (e) =>
            !e.selected &&
            nextNds.some((n) => n.id === e.source) &&
            nextNds.some((n) => n.id === e.target),
        );
        edgesRef.current = nextEds;
        saveCanvasNow();
        return nextEds;
      });
      return nextNds;
    });
  }, [saveCanvasNow, setNodes, setEdges, nodesRef, edgesRef]);

  const handleGroupSelection = useCallback(() => {
    setNodes((nds) => {
      const selected = nds.filter((n) => n.selected);
      if (selected.length === 0) return nds;

      // Bounding box over resolved rendered sizes (measured → style).
      const left = Math.min(...selected.map((n) => n.position.x));
      const top = Math.min(...selected.map((n) => n.position.y));
      const right = Math.max(
        ...selected.map((n) => n.position.x + resolveSize(n).width),
      );
      const bottom = Math.max(
        ...selected.map((n) => n.position.y + resolveSize(n).height),
      );

      const PADDING = 24;
      const nextNds = [
        ...nds,
        {
          id: `group-${Date.now()}`,
          type: "canvasGroup" as const,
          position: { x: left - PADDING, y: top - PADDING },
          style: {
            width: Math.max(120, right - left + PADDING * 2),
            height: Math.max(80, bottom - top + PADDING * 2),
            zIndex: -1,
          },
          data: { label: "Group" },
        },
      ];
      nodesRef.current = nextNds;
      saveCanvasNow();
      return nextNds;
    });
  }, [saveCanvasNow, setNodes, nodesRef]);

  const selectionCount = useCallback(
    () => (nodesRef.current ?? []).filter((n) => n.selected).length,
    [nodesRef],
  );

  return { handleDeleteSelection, handleGroupSelection, selectionCount };
}