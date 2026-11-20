import { useTabDnD } from "../hooks/useTabDnD";
import { useTabsStore } from "../store";

/** Floating tab pill that follows the pointer while a tab drag is in flight.
 * The custom ghost for pointer-driven tab drags (see
 * useTabDnD#handleTabPointerDown), so the tab can follow the pointer across
 * panes instead of the browser drawing its own drag image. */
export function TabDragGhost() {
  const dragState = useTabDnD().dragState;
  const title = useTabsStore((s) =>
    dragState ? s.tabs[dragState.tabId]?.title : undefined,
  );
  if (!dragState?.cursor) return null;

  return (
    <>
      {/* Global Iframe Drag Shield (ADR-043): Prevents sandboxed iframes from stealing pointer events during drag */}
      <div
        data-drag-shield=""
        aria-hidden="true"
        className="fixed inset-0 z-[99] cursor-grabbing select-none pointer-events-auto"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed z-[100]"
        style={{ left: dragState.cursor.x + 12, top: dragState.cursor.y + 14 }}
      >
        <div
          className="flex items-center gap-2 rounded-[var(--sat-radius-sm)] bg-[var(--sat-drag-ghost-background)] px-2 py-1.5 sat-type-body font-medium text-[var(--sat-drag-ghost-text)] max-w-[300px]"
          style={{ boxShadow: "var(--sat-drag-ghost-shadow)" }}
        >
          <span className="max-w-[260px] truncate">{title ?? dragState.tabId}</span>
        </div>
      </div>
    </>
  );
}
