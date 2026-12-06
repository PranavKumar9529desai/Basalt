import { TabStrip as UITabStrip } from "@workspace/ui/components/tabs";
import type { TabOverflowMenuAction } from "@workspace/ui/components/tabs/TabOverflowMenu";
import { cn } from "@workspace/ui/lib/utils";
import { viewRegistry } from "@workspace/views";
import {
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useMemo,
  useState,
} from "react";
import { useShallow } from "zustand/react/shallow";
import { useTabDnD } from "../hooks/useTabDnD";
import { useTabsStore } from "../store";
import { findLeaf } from "../lib/layoutTree";
import type { PaneId } from "../types";
import { TabContextMenu } from "./TabContextMenu";

export interface TabStripProps {
  /** Which pane's tab group this bar renders. Defaults to the active pane. */
  paneId?: PaneId;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onTabPointerDown?: (tabId: string) => void;
  /** Extra content rendered at the far left of the tab strip (e.g. platform traffic light spacer). */
  leftSlot?: ReactNode;
  /** Extra content rendered at the far right of the tab strip (overflow + this). */
  rightSlot?: ReactNode;
  /** Obsidian's trailing "+" affordance. */
  onCreateTab?: () => void;
  /** Pane-scoped actions surfaced in the overflow menu (split right/down). */
  actions?: TabOverflowMenuAction[];
  className?: string;
}

// TabStrip — store→view wiring for a single pane's tab strip. Rendered
// by the shell inside each leaf (ADR-043), so every pane shows its own
// tabs; the header paints its own bottom rule.
export function TabStrip({
  paneId,
  onSelectTab,
  onCloseTab,
  onTabPointerDown: onTabPointerDownProp,
  leftSlot,
  rightSlot,
  onCreateTab,
  actions,
  className,
}: TabStripProps) {
  // Project only the pane-local active status and tab records needed for rendering.
  // Using useShallow ensures the tab strip only re-renders when this specific pane's
  // active tab or tab state changes, isolating typing and tab updates from sibling panes.
  const { activeTabId, isStacked, storeActivePaneId } = useTabsStore(
    useShallow((s) => {
      const leaf = findLeaf(s.root, paneId ?? s.activePaneId);
      return {
        activeTabId: leaf?.tabGroup.activeTabId ?? null,
        isStacked: Boolean(leaf?.tabGroup.isStacked),
        storeActivePaneId: s.activePaneId,
      };
    }),
  );

  // Select ONLY the tab records and dirty flags for this pane (ADR-088).
  // Kept as two separate `useShallow` arrays so no wrapper objects are allocated
  // inside the selector.
  const tabModels = useTabsStore(
    useShallow((s) => {
      const leaf = findLeaf(s.root, paneId ?? s.activePaneId);
      const ids = leaf?.tabGroup.tabIds ?? [];
      return ids
        .map((id) => s.tabs[id])
        .filter((t): t is NonNullable<typeof t> => Boolean(t));
    }),
  );
  const dirtyFlags = useTabsStore(
    useShallow((s) => {
      const leaf = findLeaf(s.root, paneId ?? s.activePaneId);
      const ids = leaf?.tabGroup.tabIds ?? [];
      return ids.flatMap((id) =>
        s.tabs[id] ? [Boolean(s.tabRuntime[id]?.isDirty)] : [],
      );
    }),
  );
  const toggleStackedTabs = useTabsStore((s) => s.toggleStackedTabs);
  const togglePinTab = useTabsStore((s) => s.togglePinTab);
  const onToggleStacked = useCallback(() => {
    toggleStackedTabs(paneId);
  }, [toggleStackedTabs, paneId]);
  const resolvedPaneId = paneId ?? storeActivePaneId;
  const [tabMenu, setTabMenu] = useState<{
    tabId: string;
    anchor: HTMLElement;
  } | null>(null);
  const onTabContextMenu = useCallback(
    (tabId: string, event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      setTabMenu({ tabId, anchor: event.currentTarget });
    },
    [],
  );
  const tabDnD = useTabDnD();
  const hoverTarget = tabDnD.dragState?.hoverTarget ?? null;
  const tabStripTabs = useMemo(
    () =>
      tabModels.map((tab, idx) => {
        const isDirty = dirtyFlags[idx] ?? false;
        const pathViewType = tab.path.startsWith("view://")
          ? tab.path.slice("view://".length)
          : null;
        const viewType = pathViewType ?? tab.viewType;
        // Obsidian hides the root-tab icon only for markdown; every other
        // document type keeps its view icon.
        const ViewIcon =
          viewType && viewType !== "markdown"
            ? viewRegistry.get(viewType)?.icon
            : undefined;
        return {
          id: tab.id,
          title: tab.title,
          isActive: activeTabId === tab.id,
          isFile: pathViewType === null && !tab.path.startsWith("folder://"),
          icon: ViewIcon ? <ViewIcon size={14} stroke={2} /> : undefined,
          menuIcon: ViewIcon ? <ViewIcon size={14} stroke={2} /> : undefined,
          isDirty,
          isPinned: tab.isPinned,
          canClose: true,
          dropEdge:
            hoverTarget?.kind === "tab" &&
            hoverTarget.paneId === resolvedPaneId &&
            hoverTarget.tabId === tab.id
              ? hoverTarget.edge
              : undefined,
        };
      }),
    [tabModels, dirtyFlags, activeTabId, hoverTarget, resolvedPaneId],
  );
  const onTabPointerDown = useCallback(
    (tabId: string, event: PointerEvent<HTMLElement>) => {
      onTabPointerDownProp?.(tabId);
      return tabDnD.handleTabPointerDown(tabId, event);
    },
    [tabDnD, onTabPointerDownProp],
  );
  const onSelect = useCallback(
    (tabId: string) => onSelectTab(tabId),
    [onSelectTab],
  );
  const onClose = useCallback(
    (tabId: string) => onCloseTab(tabId),
    [onCloseTab],
  );
  const onTabDragStart = useCallback(
    (tabId: string, event: DragEvent<HTMLElement>) =>
      tabDnD.handleTabDragStart(tabId, event),
    [tabDnD],
  );
  const onTabDragOver = useCallback(
    (_: string, event: DragEvent<HTMLElement>) =>
      tabDnD.handleTabDragOver(event),
    [tabDnD],
  );
  const onTabDrop = useCallback(
    (tabId: string, event: DragEvent<HTMLElement>, edge: "left" | "right") =>
      tabDnD.handleTabDropOnTab(tabId, event, edge),
    [tabDnD],
  );
  const onTabDragEnd = useCallback(
    (_: string, event: DragEvent<HTMLElement>) =>
      tabDnD.handleTabDragEnd(event),
    [tabDnD],
  );

  return (
    <>
      <UITabStrip
        className={cn("min-w-0 shrink-0", className)}
        tabs={tabStripTabs}
        onSelectTab={onSelect}
        onCloseTab={onClose}
        onPinToggle={togglePinTab}
        onTabContextMenu={onTabContextMenu}
        onTabDragStart={onTabDragStart}
        onTabDragOver={onTabDragOver}
        onTabDrop={onTabDrop}
        onTabDragEnd={onTabDragEnd}
        dataPaneId={resolvedPaneId}
        onTabPointerDown={onTabPointerDown}
        leftSlot={leftSlot}
        rightSlot={rightSlot}
        onCreateTab={onCreateTab}
        isStacked={isStacked}
        onToggleStacked={onToggleStacked}
        actions={actions}
      />
      {tabMenu ? (
        <TabContextMenu
          tabId={tabMenu.tabId}
          anchor={tabMenu.anchor}
          open
          onOpenChange={(open) => {
            if (!open) setTabMenu(null);
          }}
        />
      ) : null}
    </>
  );
}
