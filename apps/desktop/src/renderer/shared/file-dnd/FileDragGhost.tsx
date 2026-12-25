import { useCallback, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { stemOf } from "@workspace/utils/pure";
import { Icon } from "@workspace/ui/components/icons";
import type { FileDragService } from "./fileDragService";

export interface FileDragGhostProps {
  readonly service: FileDragService;
}

/** Floating note pill following the cursor during a host `FileDragService` drag. */
export function FileDragGhost({ service }: FileDragGhostProps) {
  const subscribe = useCallback(
    (listener: () => void) => service.subscribe(listener),
    [service],
  );
  const getDrag = useCallback(() => service.getDraggedFile(), [service]);
  const getCursor = useCallback(() => service.getCursor(), [service]);
  const file = useSyncExternalStore(subscribe, getDrag);
  const pos = useSyncExternalStore(subscribe, getCursor);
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
