/**
 * SideDock — registry-driven side dock (ADR-018 + ADR-051).
 *
 * ADR-051: Obsidian-style dock architecture. A dock is a vertical stack of
 * dock groups; each group has an icon-only tab strip and exactly one active
 * view, and views keep-alive while hidden behind another tab. Collapsing
 * hides the dock entirely (Obsidian parity) — the header-band toggle and
 * ribbon commands are the only affordances. All state lives in the tabs
 * store's `docks` slice; this component only maps store state to primitives.
 */
import { useEffect } from "react";
import { viewRegistry } from "@workspace/views";
import type { ViewSide } from "@workspace/views";
import { DockGroupStrip, SidebarPanel } from "@workspace/ui/components/sidebar";
import type { DockGroupTabItem } from "@workspace/ui/components/sidebar";
import { useTabsStore } from "../features/tabs";
import type { DockGroupState, DockState } from "../features/tabs";

export interface SideDockProps {
  side: ViewSide;
  className?: string;
}

export function SideDock({ side, className }: SideDockProps) {
  const dock = useTabsStore((s) => s.docks[side]);
  const dockBuildDefaults = useTabsStore((s) => s.dockBuildDefaults);
  const dockSetWidth = useTabsStore((s) => s.dockSetWidth);

  // Materialize registry defaults on first render (mount happens after
  // registrations.ts has evaluated, so the registry is populated).
  useEffect(() => {
    if (!dock) dockBuildDefaults(side);
  }, [dock, dockBuildDefaults, side]);

  // Collapsed = hidden (Obsidian parity): the header-band toggle and ribbon
  // commands (dock:open.*) expand + activate.
  if (!dock || dock.collapsed) return null;

  return (
    <SidebarPanel
      side={side}
      defaultWidth={dock.width}
      minWidth={160}
      maxWidth={440}
      onWidthChange={(width) => dockSetWidth(side, width)}
      className={className}
    >
      {dock.groups.map((group) => (
        <DockGroup key={group.id} side={side} dock={dock} group={group} />
      ))}
    </SidebarPanel>
  );
}

function DockGroup({
  side,
  dock,
  group,
}: {
  side: ViewSide;
  dock: DockState;
  group: DockGroupState;
}) {
  const dockActivateTab = useTabsStore((s) => s.dockActivateTab);

  if (group.tabIds.length === 0) return null;

  const items: DockGroupTabItem[] = group.tabIds.map((id) => {
    const tab = dock.tabs[id];
    const view = tab ? viewRegistry.get(tab.viewType) : undefined;
    return {
      id,
      label: view?.name ?? tab?.viewType ?? id,
      icon: view ? <view.icon size={14} stroke={1.5} /> : null,
      active: id === group.activeTabId,
      pinned: tab?.pinned ?? false,
    };
  });

  const activeTab = group.activeTabId ? dock.tabs[group.activeTabId] : null;
  const activeView = activeTab
    ? viewRegistry.get(activeTab.viewType)
    : undefined;
  const ActiveActions = activeView?.headerActions;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DockGroupStrip
        tabs={items}
        actions={ActiveActions ? <ActiveActions /> : null}
        onActivateTab={(id) => dockActivateTab(side, id)}
      />
      {group.tabIds.map((id) => {
        const tab = dock.tabs[id];
        const view = tab ? viewRegistry.get(tab.viewType) : undefined;
        if (!tab || !view) return null;
        const active = id === group.activeTabId;
        if (view.keepAlive === false && !active) return null;
        const Content = view.component;
        return (
          <div
            key={id}
            aria-hidden={active ? undefined : "true"}
            className={active ? "min-h-0 flex-1 overflow-y-auto" : "hidden"}
          >
            <Content />
          </div>
        );
      })}
    </div>
  );
}