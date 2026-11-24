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
import {
  useDockDnd,
  useDockSash,
  useTabsStore,
  SplitPane,
} from "../features/tabs";
import { DockGroup } from "./DockGroup";
import { VaultProfile } from "./VaultProfile";

export interface SideDockProps {
  side: ViewSide;
  className?: string;
}

export const SideDock = memo(function SideDock({ side, className }: SideDockProps) {
  const dock = useTabsStore((s) => s.docks[side]);
  const dockBuildDefaults = useTabsStore((s) => s.dockBuildDefaults);
  const dockSetWidth = useTabsStore((s) => s.dockSetWidth);
  const dockSetCollapsed = useTabsStore((s) => s.dockSetCollapsed);
  const dockResizeGroups = useTabsStore((s) => s.dockResizeGroups);

  const dockRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const sashRef = useRef<HTMLDivElement>(null);
  const { caretByGroup, edgeZone, draggingTabId, state, overlayRef } = useDockDnd(
    side,
    dockRef,
  );
  const { isResizing } = useDockSash({
    side,
    panelRef,
    handleRef: sashRef,
    width: dock?.width ?? 0,
    collapsed: dock?.collapsed ?? true,
    minWidth: 200,
    onWidthChange: (nextWidth) => dockSetWidth(side, nextWidth),
    onCollapse: (collapsed) => dockSetCollapsed(side, collapsed),
  });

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
  // while the panel keeps its content pinned, so the dock slides shut without
  // re-flowing the view; the edge toggle and ribbon commands expand it.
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
        width={dock.width}
        minWidth={200}
        collapsed={dock.collapsed}
        panelRef={panelRef}
        sashRef={sashRef}
        isResizing={isResizing}
      >
        <SplitPane
          orientation="vertical"
          sashLabel="Resize dock group"
          sizes={dock.groups.map((group) => group.size)}
          onResize={(sizes) => dockResizeGroups(side, sizes)}
        >
          {dock.groups.map((group) => (
            <DockGroup
              key={group.id}
              side={side}
              dock={dock}
              group={group}
              caretIndex={caretByGroup[group.id] ?? null}
              draggingTabId={draggingTabId}
            />
          ))}
        </SplitPane>
        {side === "left" ? <VaultProfile /> : null}
      </DockPanel>
      {state.active && state.origin
        ? createPortal(
            <div
              ref={overlayRef}
              className="pointer-events-none fixed left-0 top-0 z-50 flex max-w-48 items-center gap-1.5 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 py-1 sat-type-compact text-[var(--sat-text-primary)] shadow-lg"
              style={{
                transform: "translate3d(-9999px, -9999px, 0)",
                willChange: "transform",
              }}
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
