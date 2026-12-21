import { memo, useState, useCallback } from "react";
import { NodeResizer, type NodeProps } from "@xyflow/react";
import type { CanvasXYNode } from "../lib/mapper";
import { resolveCanvasColor } from "../lib/colors";
import { CardHandles } from "./CardHandles";
import { useCanvas } from "../lib/CanvasContext";
import { CanvasCardEditor } from "../components/CanvasCardEditor";
import { useCanvasNodeVisibility } from "../hooks/useCanvasNodeVisibility";

function TextCardNodeInner({ id, data, selected }: NodeProps<CanvasXYNode>) {
  const [isEditing, setIsEditing] = useState(false);
  const canvas = useCanvas();
  const { nodeRef, isVisible } = useCanvasNodeVisibility(selected || isEditing);
  const text = (data.text as string) || "";

  const borderColor = resolveCanvasColor(
    data.color as string | undefined,
    "var(--sat-layout-border)",
  );

  const handleDoubleClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setIsEditing(true);
  }, []);

  const handleCommit = useCallback(
    (newText: string) => {
      setIsEditing(false);
      canvas.updateNodeData(id, { text: newText });
    },
    [id, canvas],
  );

  const handleCancel = useCallback(() => {
    setIsEditing(false);
  }, []);

  return (
    <div ref={nodeRef} className="group relative w-full h-full">
      {selected && (
        <NodeResizer
          minWidth={160}
          minHeight={80}
          isVisible={true}
          onResizeEnd={() => canvas.saveNow()}
        />
      )}
      <CardHandles borderColor={borderColor} selected={selected} />

      <div
        className={`w-full h-full rounded-md border-2 bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] shadow-sm overflow-hidden flex flex-col ${isEditing ? "cursor-text" : "cursor-grab active:cursor-grabbing"}`}
        style={{ borderColor, contain: "layout style paint" }}
        onDoubleClick={!isEditing ? handleDoubleClick : undefined}
      >
        <div className="flex-1 w-full h-full min-h-0 overflow-hidden">
          {isVisible ? (
            isEditing || text ? (
              <CanvasCardEditor
                text={text}
                isEditing={isEditing}
                sourcePath={canvas.path}
                onCommit={handleCommit}
                onCancel={handleCancel}
              />
            ) : (
              <div className="w-full h-full p-2 sat-type-compact text-[var(--sat-text-muted)] italic select-none">
                Double-click to edit
              </div>
            )
          ) : (
            <div
              className="canvas-node-placeholder w-full h-full bg-[var(--sat-surface-2)]"
              aria-label="Canvas card content not loaded"
            />
          )}
        </div>
      </div>
    </div>
  );
}

export const TextCardNode = memo(TextCardNodeInner);
