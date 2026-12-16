import { useEffect, useRef } from "react";
import { Sash } from "@workspace/ui/components/sash";
import { createSashInteraction } from "@workspace/ui/lib/sashInteraction";

const COLUMN_MIN_WIDTH_PX = 80;

export interface ColumnResizeSashProps {
  columnId: string;
  label: string;
  getStartWidth: () => number;
  onResize: (columnId: string, width: number) => void;
}

export function ColumnResizeSash({
  columnId,
  label,
  getStartWidth,
  onResize,
}: ColumnResizeSashProps) {
  const sashRef = useRef<HTMLDivElement>(null);
  const getStartWidthRef = useRef(getStartWidth);
  getStartWidthRef.current = getStartWidth;
  const onResizeRef = useRef(onResize);
  onResizeRef.current = onResize;

  useEffect(() => {
    const handle = sashRef.current;
    if (!handle) return;
    let startWidth = 0;
    let travelled = 0;
    const sash = createSashInteraction(handle, {
      orientation: "vertical",
      label: `Resize ${label}`,
      onStart: () => {
        handle.setAttribute("data-sash-active", "true");
        startWidth = getStartWidthRef.current();
        travelled = 0;
      },
      onChange: (delta) => {
        travelled += delta.dx;
        onResizeRef.current(
          columnId,
          Math.max(COLUMN_MIN_WIDTH_PX, Math.round(startWidth + travelled)),
        );
      },
      onEnd: () => {
        handle.removeAttribute("data-sash-active");
      },
      onCancel: () => {
        handle.removeAttribute("data-sash-active");
        if (travelled !== 0) onResizeRef.current(columnId, startWidth);
      },
    });
    return () => sash.dispose();
  }, [columnId, label]);

  return (
    <Sash
      ref={sashRef}
      orientation="vertical"
      edge="end"
      label={`Resize ${label}`}
      onPointerDown={(event) => event.stopPropagation()}
    />
  );
}
