/**
 * SideDock — registry-driven side dock (ADR-011 + ADR-043). Hosts dock
 * groups (DockGroup) that render registered dock views; group/tab chrome
 * lives in ./DockGroup and ./DockTab so each concern stays small.
 *
 * Also owns dock tab dragging (useDockDnd) and the drag-overlay label portal.
 */
import { memo, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { viewRegistry } from "@workspace/views";
import type { ViewSide } from "@workspace/views";
import { DockPanel } from "@workspace/ui/components/dock";
import { cn } from "@workspace/ui/lib/utils";
import { useDockDnd, useTabsStore } from "../features/tabs";
import { DockGroup } from "./DockGroup";

export interface SideDockProps {
  side: ViewSide;
  className?: string;
}

export const SideDock = memo(function SideDock({ side, className }: SideDockProps) {
  const dock = useTabsStore((s) => s.docks[side]);
  const dockBuildDefaults = useTabsStore((s) => s.dockBuildDefaults);
  const dockSetWidth = useTabsStore((s) => s.dockSetWidth);

  const dockRef = useRef<HTMLDivElement>(null);
  const { caretByGroup, edgeZone, draggingTabId, state } = useDockDnd(
    side,
    dockRef,
  );
  const dockPosition = state.active ? state.position : null;

  // Overlay shows the dragged tab's registry label.
  const draggedLabel = useMemo(() => {
    if (!state.origin) return "";
    const tab = dock?.tabs[state.origin.tabId];
    return tab ? (viewRegistry.get(tab.viewType)?.name ?? tab.viewType) : "";
  }, [dock, state.origin]);

  // Materialize registry defaults on first render (mount happens after
  // registrations.ts has evaluated, so the registry is populated).
  useEffect(() => {
    if (!dock) dockBuildDefaults(side);
  }, [dock, dockBuildDefaults, side]);

  // Collapsed stays mounted (ADR-043 parity): DockPanel animates width → 0
  // so the grid column slides shut; the header-band toggle and ribbon
  // commands (dock:open.*) expand + activate.
  if (!dock) return null;

  return (
    <div
      ref={dockRef}
      className={cn("relative flex h-full min-h-0", className)}
    >
      {edgeZone ? (
        <div
          aria-hidden="true"
          data-dock-edge={edgeZone}
          className={
            edgeZone === "before"
              ? "pointer-events-none absolute inset-x-0 top-0 z-10 h-5 rounded-t border-b-2 border-dashed border-[var(--sat-accent-primary)] bg-[var(--sat-accent-primary)]/10"
              : "pointer-events-none absolute inset-x-0 bottom-0 z-10 h-5 rounded-b border-t-2 border-dashed border-[var(--sat-accent-primary)] bg-[var(--sat-accent-primary)]/10"
          }
        />
      ) : null}
      <DockPanel
        side={side}
        defaultWidth={dock.width}
        minWidth={160}
        maxWidth={440}
        collapsed={dock.collapsed}
        onWidthChange={(width) => dockSetWidth(side, width)}
      >
        {dock.groups.map((group) => (
          <DockGroup
            key={group.id}
            side={side}
            dock={dock}
            group={group}
            caretIndex={caretByGroup[group.id] ?? null}
            draggingTabId={draggingTabId}
            actionsAlign={side === "left" ? "start" : "end"}
          />
        ))}
      </DockPanel>
      {dockPosition && state.origin
        ? createPortal(
            <div
              className="pointer-events-none fixed z-50 flex max-w-48 items-center gap-1.5 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 py-1 sat-type-compact text-[var(--sat-text-primary)] shadow-lg"
              style={{ left: dockPosition.x + 10, top: dockPosition.y + 12 }}
            >
              {viewRegistry.get(
                dock.tabs[state.origin.tabId]?.viewType ?? "",
              ) ? (
                <ViewIcon
                  viewType={dock.tabs[state.origin.tabId]?.viewType ?? ""}
                />
              ) : null}
              <span className="truncate">{draggedLabel}</span>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
});

function ViewIcon({ viewType }: { viewType: string }) {
  const view = viewRegistry.get(viewType);
  if (!view || !view.icon) return null;
  const Icon = view.icon;
  return <Icon size={14} stroke={2} />;
}
