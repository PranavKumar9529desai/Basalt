import { memo } from "react";
import type { NodeProps } from "@xyflow/react";
import type { CanvasXYNode } from "../lib/mapper";

/** Fallback renderer for canvas nodes whose JSON Canvas type this build
 *  doesn't know (e.g. an Obsidian extension kind). The node is preserved
 *  verbatim and round-tripped unmodified on save — this card only displays
 *  it. */
function UnknownCardInner({ data }: NodeProps<CanvasXYNode>) {
  const raw = data?.raw as { type?: string } | undefined;
  const label = raw?.type ?? "unknown";

  return (
    <div className="w-full h-full rounded-md border-2 border-dashed border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]/60 flex flex-col items-center justify-center gap-1 select-none">
      <span className="text-xs font-medium text-[var(--sat-text-muted)]">
        Unsupported node
      </span>
      <span className="text-[var(--sat-type-xs)] text-[var(--sat-text-faint)] max-w-full truncate px-2">
        {label}
      </span>
    </div>
  );
}

export const UnknownCardNode = memo(UnknownCardInner);
