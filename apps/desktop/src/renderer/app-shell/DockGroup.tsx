/**
 * DockGroup — one group of dock tabs inside a side dock (ADR-043 "dock
 * group"). Renders the group strip (tabs + actions + context menu) and the
 * active/keep-alive tab bodies.
 *
 * Observes the whole dock slice for group state; per-tab keep-alive stability
 * is delegated to DockTab so sibling updates don't rerender expensive views.
 */
import { IconLayoutSidebarLeftCollapse, IconLayoutSidebarRightCollapse } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/ui/tooltip";
import { ViewHeader } from "@workspace/ui/components/view-header";
import { viewRegistry, type ViewSide } from "@workspace/views";
import { DockGroupStrip } from "@workspace/ui/components/dock";
import type {
  DockGroupTabItem,
  DockTabMenuEntry,
} from "@workspace/ui/components/dock";
import { useTabsStore } from "../features/tabs";
import type { DockGroupState, DockState, DockTabState } from "../features/tabs";
import { CAPTION_GUTTER_CLASS, isLinuxPlatform, isWindowsPlatform } from "./WindowControls";
import { DockTab } from "./DockTab";

interface DockGroupProps {
  side: ViewSide;
  dock: DockState;
  group: DockGroupState;
  caretIndex: number | null;
  draggingTabId: string | null;
  actionsAlign: "start" | "end";
}

export function DockGroup({
  side,
  dock,
  group,
  caretIndex,
  draggingTabId,
  actionsAlign,
}: DockGroupProps) {
  const dockActivateTab = useTabsStore((s) => s.dockActivateTab);
  const dockCloseTab = useTabsStore((s) => s.dockCloseTab);
  const dockSetPinned = useTabsStore((s) => s.dockSetPinned);
  const dockSplitGroup = useTabsStore((s) => s.dockSplitGroup);
  const dockMergeTab = useTabsStore((s) => s.dockMergeTab);
  const dockOpenInPane = useTabsStore((s) => s.dockOpenInPane);
  const dockSetCollapsed = useTabsStore((s) => s.dockSetCollapsed);
  const isFirstGroup = dock.groups.indexOf(group) === 0;
  const showLeadingToggle = isFirstGroup && !dock.collapsed;
  const ToggleIcon =
    side === "left"
      ? IconLayoutSidebarLeftCollapse
      : IconLayoutSidebarRightCollapse;
  const leadingToggle = showLeadingToggle ? (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="sat-ghost"
            aria-label={`Collapse ${side} dock`}
            onClick={() => dockSetCollapsed(side, true)}
            className="h-[35px] w-9 shrink-0 rounded-t-[4px] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
          >
            <ToggleIcon size={16} stroke={2} />
          </Button>
        }
      />
      <TooltipContent side="bottom">
        <span>Collapse {side} dock</span>
      </TooltipContent>
    </Tooltip>
  ) : null;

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
    if (view && view.placement !== "dock") {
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
      icon: view?.icon ? <view.icon size={16} stroke={2} /> : null,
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

  const isTopRightGroup =
    side === "right" && dock.groups.indexOf(group) === 0;
  // Only the 126px caption gutter is reserved inside the dock: the right-dock
  // toggle now lives in the pane tab strip, so reserving it here squeezed the
  // dock tabs out from under the caption buttons.
  const rightPadding = isTopRightGroup
    ? isWindowsPlatform() || isLinuxPlatform()
      ? CAPTION_GUTTER_CLASS
      : "pr-[40px]"
    : "";

  // Left-dock actions sit beside the view icons (Obsidian). Right-dock actions
  // belong to the view header row, like `.view-actions` — keeping them in the
  // tab strip stole the width the tabs need and forced everything into "more".
  const stripActions =
    ActiveActions && side === "left" ? <ActiveActions /> : null;
  const viewActions =
    ActiveActions && side === "right" ? <ActiveActions /> : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DockGroupStrip
        tabs={items}
        leading={leadingToggle}
        actions={stripActions}
        onActivateTab={(id) => dockActivateTab(side, id)}
        groupId={group.id}
        caretIndex={caretIndex}
        draggingTabId={draggingTabId ?? undefined}
        actionsAlign={actionsAlign}
        className={rightPadding}
      />
      {viewActions ? (
        <ViewHeader actions={viewActions} className="justify-end" />
      ) : null}
      {group.tabIds.map((id) => {
        const tab = dock.tabs[id];
        if (!tab) return null;
        const view = viewRegistry.get(tab.viewType);
        const active = id === group.activeTabId;
        if (!view) {
          if (!active) return null;
          return (
            <div
              key={id}
              className="flex min-h-0 flex-1 items-center justify-center p-4 text-xs text-[var(--sat-text-muted)] select-none"
            >
              View loading or unavailable: {tab.viewType}
            </div>
          );
        }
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
