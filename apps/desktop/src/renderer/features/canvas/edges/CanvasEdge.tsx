import { memo } from "react";
import { BaseEdge, EdgeLabelRenderer, type EdgeProps } from "@xyflow/react";
import { resolveCanvasColor } from "../lib/colors";
import { createCanvasBezier } from "../lib/bezier";
import type { CanvasNodeObstacle } from "../lib/route";

function CanvasEdgeInner({
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style = {},
  markerEnd,
  label,
  data,
}: EdgeProps) {
  const { path: edgePath, labelX, labelY } = createCanvasBezier(
    {
      id: source,
      point: { x: sourceX, y: sourceY },
      side: sourcePosition,
    },
    {
      id: target,
      point: { x: targetX, y: targetY },
      side: targetPosition,
    },
    (data?.canvasObstacles as CanvasNodeObstacle[] | undefined) ?? [],
  );

  const strokeColor =
    (style?.stroke as string) ||
    (data?.color
      ? resolveCanvasColor(data.color as string)
      : "var(--sat-accent-primary)");

  return (
    <>
      <BaseEdge
        path={edgePath}
        markerEnd={markerEnd}
        style={{ stroke: strokeColor, strokeWidth: 2, ...style }}
      />
      {label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "all",
            }}
            className="nodrag nopan bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] border border-[var(--sat-layout-border)] rounded px-2 py-0.5 sat-type-compact font-medium shadow-sm"
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const CanvasEdge = memo(CanvasEdgeInner);
