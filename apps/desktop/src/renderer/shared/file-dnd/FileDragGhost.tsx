/**
 * FileDragGhost — floating note pill that follows the cursor while a file
 * drag is in flight. Rendered through a portal so it floats above every pane
 * and dock. Split out of useFileDrag.tsx so the hook file stays hook-only
 * (CONVENTIONS §1.1: a component file is named after its component).
 */
import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { stemOf } from "@workspace/utils/pure";
import { Icon } from "@workspace/ui/components/icons";
import { getCursorSnapshot, getDragSnapshot, subscribe } from "./state";

export function FileDragGhost() {
  const file = useSyncExternalStore(subscribe, getDragSnapshot);
  const pos = useSyncExternalStore(subscribe, getCursorSnapshot);
  if (!file || !pos) return null;
  return createPortal(
    <div
      className="pointer-events-none fixed z-[100] flex items-center gap-2 rounded-md bg-[var(--sat-surface-2)] px-2.5 py-1.5 sat-type-body text-[var(--sat-text-primary)] shadow-lg ring-1 ring-[var(--sat-layout-border)]"
      style={{ left: pos.x + 12, top: pos.y + 10 }}
    >
      <Icon
        name="file-text"
        size={14}
        stroke={2}
        className="h-3.5 w-3.5 shrink-0 text-[var(--sat-accent-primary)]"
      />
      <span className="max-w-[200px] truncate">
        {stemOf(file.name) || file.name}
      </span>
    </div>,
    document.body,
  );
}
