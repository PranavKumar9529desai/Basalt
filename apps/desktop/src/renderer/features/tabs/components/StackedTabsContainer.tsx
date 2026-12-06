import { Fragment, useRef } from "react";
import type { ReactNode } from "react";
import type { PaneId, TabId, TabWithRuntime } from "../types";
import { useSlidingTabs } from "../hooks/useSlidingTabs";
import { StackedTabSpine } from "./StackedTabSpine";

interface StackedTabsContainerProps {
  paneId: PaneId;
  tabIds: TabId[];
  activeTabId: TabId | null;
  tabs: Record<TabId, TabWithRuntime>;
  renderTab: (tab: TabWithRuntime, activeTabId: TabId | null) => ReactNode;
  onSelectTab: (tabId: TabId) => void;
  onCloseTab: (tabId: TabId) => void;
  header?: ReactNode;
}

export function StackedTabsContainer({
  paneId,
  tabIds,
  activeTabId,
  tabs,
  renderTab,
  onSelectTab,
  onCloseTab,
  header,
}: StackedTabsContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sliding = useSlidingTabs(tabIds, activeTabId, containerRef);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {header}
      <div
        ref={containerRef}
        className="sat-stacked-tabs-container mod-stacked relative flex flex-row min-h-0 flex-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:!hidden [&::-webkit-scrollbar]:!h-0 [&::-webkit-scrollbar]:!w-0 w-full h-full"
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
        data-pane-id={paneId}
        onScroll={sliding.onScroll}
      >
        {tabIds.map((tabId) => {
          const tab = tabs[tabId];
          if (!tab) return null;
          return (
            <Fragment key={tabId}>
              <StackedTabSpine
                tab={{
                  id: tab.id,
                  title: tab.title,
                  isDirty: tab.isDirty,
                  isPinned: tab.isPinned,
                  isActive: tabId === activeTabId,
                  viewType: tab.viewType,
                }}
                paneId={paneId}
                onSelect={onSelectTab}
                onClose={onCloseTab}
                onWheel={sliding.onWheel}
              />
              <div
                className="sat-stacked-leaf sticky top-0 bottom-0 h-full shrink-0 [contain:strict] bg-[var(--sat-editor-background)] shadow-[var(--sat-tab-stacked-shadow)] [&.is-hidden]:pointer-events-none [&.is-hidden>*]:!hidden"
                data-stacked-pane=""
                data-stacked-tab-id={tabId}
              >
                {renderTab(tab, activeTabId)}
              </div>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
