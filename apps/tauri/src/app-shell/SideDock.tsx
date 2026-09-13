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
import {
  memo,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { createPortal } from "react-dom";
import { leafRegistry, viewRegistry } from "@workspace/views";
import type { ViewSide } from "@workspace/views";
import {
  DockGroupStrip,
  SidebarPanel,
  type DockGroupTabItem,
  type DockTabMenuEntry,
} from "@workspace/ui/components/sidebar";
import {
  DockTabContextProvider,
  useDockDnd,
  useTabsStore,
} from "../features/tabs";
import type { DockGroupState, DockState, DockTabState } from "../features/tabs";

export interface SideDockProps {
  side: ViewSide;
  className?: string;
}

export function SideDock({ side, className }: SideDockProps) {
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

  // Collapsed = hidden (Obsidian parity): the header-band toggle and ribbon
  // commands (dock:open.*) expand + activate.
  if (!dock || dock.collapsed) return null;

  return (
    <div ref={dockRef} className="relative flex h-full min-h-0">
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
      <SidebarPanel
        side={side}
        defaultWidth={dock.width}
        minWidth={160}
        maxWidth={440}
        onWidthChange={(width) => dockSetWidth(side, width)}
        className={className}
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
      </SidebarPanel>
      {dockPosition && state.origin ? (
        createPortal(
          <div
            className="pointer-events-none fixed z-50 flex max-w-48 items-center gap-1.5 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 py-1 text-xs text-[var(--sat-text-primary)] shadow-lg"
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
      ) : null}
    </div>
  );
}

function ViewIcon({ viewType }: { viewType: string }) {
  const view = viewRegistry.get(viewType);
  if (!view) return null;
  const Icon = view.icon;
  return <Icon size={14} stroke={1.5} />;
}

function DockGroup({
  side,
  dock,
  group,
  caretIndex,
  draggingTabId,
  actionsAlign,
}: {
  side: ViewSide;
  dock: DockState;
  group: DockGroupState;
  caretIndex: number | null;
  draggingTabId: string | null;
  actionsAlign: "start" | "end";
}) {
  const dockActivateTab = useTabsStore((s) => s.dockActivateTab);
  const dockCloseTab = useTabsStore((s) => s.dockCloseTab);
  const dockSetPinned = useTabsStore((s) => s.dockSetPinned);
  const dockSplitGroup = useTabsStore((s) => s.dockSplitGroup);
  const dockMergeTab = useTabsStore((s) => s.dockMergeTab);
  const dockOpenInPane = useTabsStore((s) => s.dockOpenInPane);

  if (group.tabIds.length === 0) return null;

  const groupLabel = (g: DockGroupState): string => {
    const first = g.tabIds[0] ? dock.tabs[g.tabIds[0]] : null;
    const name = first ? viewRegistry.get(first.viewType)?.name : undefined;
    return `Group ${dock.groups.indexOf(g) + 1}${name ? ` — ${name}` : ""}`;
  };

  const buildMenu = (tab: DockTabState): DockTabMenuEntry[] => {
    const view = viewRegistry.get(tab.viewType);
    const entries: DockTabMenuEntry[] = [
      {
        id: "activate",
        label: "Activate",
        onSelect: () => dockActivateTab(side, tab.id),
      },
    ];
    if (leafRegistry.get(tab.viewType)) {
      entries.push({
        id: "open-in-pane",
        label: "Open in main editor",
        onSelect: () => dockOpenInPane(tab.id),
      });
    }
    entries.push(
      {
        id: "close",
        label: "Close",
        disabled: view?.closable === false,
        onSelect: () => dockCloseTab(side, tab.id),
      },
      {
        id: "pin",
        label: tab.pinned ? "Unpin" : "Pin",
        disabled: view?.canPin === false,
        onSelect: () => dockSetPinned(side, tab.id, !tab.pinned),
      },
      {
        id: "split-after",
        label: "Split to new group below",
        onSelect: () => dockSplitGroup(side, tab.id, "after"),
      },
      {
        id: "split-before",
        label: "Split to new group above",
        onSelect: () => dockSplitGroup(side, tab.id, "before"),
      },
    );
    const others = dock.groups.filter((g) => g.id !== group.id);
    if (others.length > 0) {
      entries.push({
        id: "move-to",
        label: "Move to group",
        submenu: others.map((g) => ({
          id: g.id,
          label: groupLabel(g),
          onSelect: () => dockMergeTab(side, tab.id, g.id),
        })),
      });
    }
    return entries;
  };

  const items: DockGroupTabItem[] = group.tabIds.map((id) => {
    const tab = dock.tabs[id];
    const view = tab ? viewRegistry.get(tab.viewType) : undefined;
    return {
      id,
      label: view?.name ?? tab?.viewType ?? id,
      icon: view ? <view.icon size={14} stroke={1.5} /> : null,
      active: id === group.activeTabId,
      pinned: tab?.pinned ?? false,
      menuItems: tab ? buildMenu(tab) : undefined,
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
        groupId={group.id}
        caretIndex={caretIndex}
        draggingTabId={draggingTabId ?? undefined}
        actionsAlign={actionsAlign}
      />
      {group.tabIds.map((id) => {
        const tab = dock.tabs[id];
        const view = tab ? viewRegistry.get(tab.viewType) : undefined;
        if (!tab || !view) return null;
        const active = id === group.activeTabId;
        if (view.keepAlive === false && !active) return null;
        const Content = view.component;
        return (
          <DockTab
            key={id}
            side={side}
            groupId={group.id}
            tab={tab}
            active={active}
            Content={Content}
            dockSetPinned={dockSetPinned}
          />
        );
      })}
    </div>
  );
}

/**
 * Stable host for a keep-alive dock view. DockGroup itself observes the whole
 * dock slice, but an unchanged tab should not receive a fresh context object
 * (or rerender its potentially expensive view) on every sibling update.
 */
const DockTab = memo(function DockTab({
  side,
  groupId,
  tab,
  active,
  Content,
  dockSetPinned,
}: {
  side: ViewSide;
  groupId: string;
  tab: DockTabState;
  active: boolean;
  Content: NonNullable<ReturnType<typeof viewRegistry.get>>["component"];
  dockSetPinned: (side: ViewSide, tabId: string, pinned: boolean) => void;
}) {
  const setPinned = useCallback(
    (pinned: boolean) => dockSetPinned(side, tab.id, pinned),
    [dockSetPinned, side, tab.id],
  );
  const contextValue = useMemo(
    () => ({
      side,
      groupId,
      tabId: tab.id,
      viewType: tab.viewType,
      pinned: tab.pinned ?? false,
      setPinned,
    }),
    [side, groupId, tab.id, tab.viewType, tab.pinned, setPinned],
  );

  return (
    <DockTabContextProvider value={contextValue}>
      <div
        aria-hidden={active ? undefined : "true"}
        className={active ? "min-h-0 flex-1 overflow-y-auto" : "hidden"}
      >
        <Suspense fallback={null}>
          <Content />
        </Suspense>
      </div>
    </DockTabContextProvider>
  );
});
