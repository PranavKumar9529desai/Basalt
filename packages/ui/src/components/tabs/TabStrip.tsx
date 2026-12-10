import { Icon } from "@workspace/ui/components/icons";
import { cn } from "@workspace/ui/lib/utils";
import type { DragEvent, MouseEvent, PointerEvent, ReactNode } from "react";
import { lazy, memo, Suspense, useCallback, useRef, useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { ToolbarIconButton } from "../toolbar-icon-button";
import { Tab } from "./Tab";
import { TAB_STRIP_CLASS } from "./tab-styles";
import type { TabData } from "./types";
import { useTabDragDrop } from "./useTabDragDrop";
import { useTabOverflow } from "./useTabOverflow";
import type { TabOverflowMenuAction } from "./TabOverflowMenu";
import { ClosingTab, useTabReflow } from "./reflow";

// The overflow popover is lazy: the chevron trigger in TabStrip renders at
// boot, while the popover content (and its ui-popup band) loads on first open.
const TabOverflowMenu = lazy(() =>
  import("./TabOverflowMenu").then((m) => ({ default: m.TabOverflowMenu })),
);

export interface TabStripProps {
  tabs: TabData[];
  onSelectTab?: (tabId: string) => void;
  onCloseTab?: (tabId: string) => void;
  onPinToggle?: (tabId: string) => void;
  onTabContextMenu?: (tabId: string, event: MouseEvent<HTMLDivElement>) => void;
  /** Pane id stamped on every pill (`data-tab-pane-id`) for pointer drag hit-testing. */
  dataPaneId?: string;
  onTabPointerDown?: (tabId: string, event: PointerEvent<HTMLElement>) => void;
  onTabDragStart?: (tabId: string, event: DragEvent<HTMLElement>) => void;
  onTabDragOver?: (tabId: string, event: DragEvent<HTMLElement>) => void;
  onTabDrop?: (
    tabId: string,
    event: DragEvent<HTMLElement>,
    edge: "left" | "right",
  ) => void;
  onTabDragEnd?: (tabId: string, event: DragEvent<HTMLElement>) => void;
  /** Leading edge content (traffic-light inset when this bar is the top-left cell). */
  leftSlot?: ReactNode;
  /** Trailing controls after the tab-list chevron (dock toggle + caption inset). */
  rightSlot?: ReactNode;
  /** Obsidian's trailing "+" affordance, placed after the strip. */
  onCreateTab?: () => void;
  className?: string;
  isStacked?: boolean;
  onToggleStacked?: () => void;
  /** Pane-scoped actions surfaced in the overflow menu (split right/down). */
  actions?: TabOverflowMenuAction[];
}

// TabCell wraps Tab with a stable elementRef callback so that
// React.memo on Tab is not defeated by a new inline function every
// render. All other event handlers pass through as stable references.
interface TabCellProps {
  tab: TabData;
  setTabRef: (id: string, el: HTMLDivElement | null) => void;
  onSelect?: (tabId: string) => void;
  onClose?: (tabId: string) => void;
  onPinToggle?: (tabId: string) => void;
  onContextMenu?: (tabId: string, event: MouseEvent<HTMLDivElement>) => void;
  dataPaneId?: string;
  onPointerDown?: (tabId: string, event: PointerEvent<HTMLElement>) => void;
  onDragStart?: (tabId: string, event: DragEvent<HTMLElement>) => void;
  onDragOver?: (tabId: string, event: DragEvent<HTMLElement>) => void;
  onDrop?: (tabId: string, event: DragEvent<HTMLElement>) => void;
  onDragEnd?: (tabId: string, event: DragEvent<HTMLElement>) => void;
  showDropIndicator?: "left" | "right";
  hidden?: boolean;
}

const TabCell = memo(function TabCell({
  tab,
  setTabRef,
  onSelect,
  onClose,
  onPinToggle,
  onContextMenu,
  dataPaneId,
  onPointerDown,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  showDropIndicator,
  hidden,
}: TabCellProps) {
  const elementRef = useCallback(
    (el: HTMLDivElement | null) => setTabRef(tab.id, el),
    [tab.id, setTabRef],
  );

  return (
    <Tab
      tab={tab}
      elementRef={elementRef}
      onSelect={onSelect}
      onClose={onClose}
      onPinToggle={onPinToggle}
      onContextMenu={onContextMenu}
      dataPaneId={dataPaneId}
      onPointerDown={onPointerDown}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      showDropIndicator={showDropIndicator}
      hidden={hidden}
    />
  );
});

export function TabStrip({
  tabs,
  onSelectTab,
  onCloseTab,
  onPinToggle,
  onTabContextMenu,
  dataPaneId,
  onTabPointerDown,
  onTabDragStart,
  onTabDragOver,
  onTabDrop,
  onTabDragEnd,
  leftSlot,
  rightSlot,
  onCreateTab,
  className,
  isStacked,
  onToggleStacked,
  actions,
}: TabStripProps) {
  const dropdownWrapperRef = useRef<HTMLDivElement>(null);
  const overflowTriggerRef = useRef<HTMLButtonElement>(null);
  const [overflowOpen, setOverflowOpen] = useState(false);

  const {
    containerRef,
    tabRefs,
    setTabRef: overflowSetTabRef,
    visibleTabCount,
    visibleTabStart,
  } = useTabOverflow(tabs, dropdownWrapperRef);

  const {
    registerTab,
    closingTabs,
    onStripPointerEnter,
    onStripPointerLeave,
    onStripClickCapture,
  } = useTabReflow({
    stripRef: containerRef,
    tabs,
    onRepeatClose: onCloseTab,
    tabIds: tabs.map((tab) => tab.id),
    visibleTabIds: tabs
      .slice(visibleTabStart, visibleTabStart + visibleTabCount)
      .map((tab) => tab.id),
    activeTabId: tabs.find((tab) => tab.isActive)?.id,
  });

  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  const setTabRef = useCallback(
    (id: string, el: HTMLDivElement | null) => {
      const tab = tabsRef.current.find((entry) => entry.id === id);
      registerTab(id, el, tab);
      overflowSetTabRef(id, el);
    },
    [registerTab, overflowSetTabRef],
  );

  const {
    dropIndicator,
    dropIndicatorRef,
    setDropIndicatorBoth,
    handleInternalDragOver,
    handleInternalDrop,
    handleInternalDragEnd,
  } = useTabDragDrop(tabRefs, onTabDragOver, onTabDrop, onTabDragEnd);

  return (
    <div
      role="tablist"
      aria-label="Open tabs"
      tabIndex={-1}
      className={cn(
        TAB_STRIP_CLASS,
        "basalt-drag-region relative px-2",
        className,
      )}
      onKeyDown={(event) => {
        if (!onSelectTab) return;
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
          return;
        }
        const target =
          event.target instanceof HTMLElement
            ? event.target.closest<HTMLElement>("[data-tab-id]")
            : null;
        const currentId = target?.dataset.tabId;
        if (!currentId) return;
        const currentIndex = tabs.findIndex((tab) => tab.id === currentId);
        if (currentIndex < 0) return;
        const nextIndex =
          event.key === "ArrowLeft"
            ? (currentIndex - 1 + tabs.length) % tabs.length
            : event.key === "ArrowRight"
              ? (currentIndex + 1) % tabs.length
              : event.key === "Home"
                ? 0
                : tabs.length - 1;
        const nextTab = tabs[nextIndex];
        if (!nextTab || nextTab.disabled) return;
        event.preventDefault();
        onSelectTab(nextTab.id);
        requestAnimationFrame(() => tabRefs.current.get(nextTab.id)?.focus());
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const indicator = dropIndicatorRef.current;
        if (!indicator) return;
        setDropIndicatorBoth(null);
        onTabDrop?.(
          indicator.tabId,
          e as unknown as DragEvent<HTMLElement>,
          indicator.edge,
        );
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDropIndicatorBoth(null);
        }
      }}
    >
      {leftSlot ? (
        <div
          data-header-slot="leading"
          className="flex shrink-0 self-stretch items-center"
        >
          {leftSlot}
        </div>
      ) : null}

      {/* Tab strip — content-sized, shrinks before the + and chevron; the
          inner box extends one pixel over the header rule so the active tab
          paints the line away without a separate overlay. */}
      <div
        ref={containerRef}
        data-header-slot="strip"
        className="relative flex h-[calc(100%+1px)] -mb-px min-w-0 flex-[0_1_auto] overflow-clip [overflow-clip-margin:20px]"
        onPointerEnter={onStripPointerEnter}
        onPointerLeave={onStripPointerLeave}
        onClickCapture={onStripClickCapture}
      >
        {!isStacked && (
          <>
            <div className="relative flex h-full min-w-0 flex-1 items-end gap-0 px-[6px]">
              {tabs.map((tab, index) => (
                <TabCell
                  key={tab.id}
                  tab={tab}
                  setTabRef={setTabRef}
                  onSelect={onSelectTab}
                  onClose={onCloseTab}
                  onPinToggle={onPinToggle}
                  onContextMenu={onTabContextMenu}
                  dataPaneId={dataPaneId}
                  onPointerDown={onTabPointerDown}
                  onDragStart={onTabDragStart}
                  onDragOver={handleInternalDragOver}
                  onDrop={handleInternalDrop}
                  onDragEnd={handleInternalDragEnd}
                  showDropIndicator={
                    tab.dropEdge ??
                    (dropIndicator?.tabId === tab.id
                      ? dropIndicator.edge
                      : undefined)
                  }
                  hidden={
                    index < visibleTabStart ||
                    index >= visibleTabStart + visibleTabCount
                  }
                />
              ))}
              {/* Explicit end drop zone */}
              {tabs.length > 0 && visibleTabCount > 0 && (
                <div
                  aria-hidden="true"
                  className="basalt-no-drag-region absolute inset-y-0 right-0 w-6"
                  onDragOver={(e) => {
                    e.preventDefault();
                    const last = tabs[visibleTabStart + visibleTabCount - 1];
                    if (!last) return;
                    if (
                      dropIndicatorRef.current?.tabId === last.id &&
                      dropIndicatorRef.current.edge === "right"
                    )
                      return;
                    setDropIndicatorBoth({ tabId: last.id, edge: "right" });
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const last = tabs[visibleTabStart + visibleTabCount - 1];
                    if (!last) return;
                    setDropIndicatorBoth(null);
                    onTabDrop?.(
                      last.id,
                      e as unknown as DragEvent<HTMLElement>,
                      "right",
                    );
                  }}
                />
              )}
            </div>
          </>
        )}
        {closingTabs.map(({ id, tab, rect }) => (
          <ClosingTab key={id} tab={tab} rect={rect} />
        ))}
      </div>

      {onCreateTab && tabs.length > 0 ? (
        <ToolbarIconButton
          label="New tab"
          variant="sat-ghost"
          data-header-slot="new-tab"
          onClick={onCreateTab}
          className="basalt-no-drag-region ml-2 mr-1 h-7 w-7 self-center"
          icon={<Icon name="plus" size={16} stroke={2} />}
        />
      ) : null}

      {/* Spacer owns the drag region between the strip and the tab-list
          chevron, exactly like Obsidian's `.workspace-tab-header-spacer`. */}
      <div
        aria-hidden="true"
        data-header-slot="spacer"
        className="basalt-drag-region min-w-0 flex-1 self-stretch"
      />

      <div
        ref={dropdownWrapperRef}
        data-header-slot="tab-list"
        className="basalt-no-drag-region flex shrink-0 items-center self-stretch"
      >
        <Button
          ref={overflowTriggerRef}
          type="button"
          variant="ghost"
          aria-label="Show all tabs"
          aria-expanded={overflowOpen}
          aria-haspopup="dialog"
          onClick={() => setOverflowOpen(true)}
          className="flex h-full items-center gap-1 px-1.5 sat-type-compact font-medium text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)]"
        >
          <Icon name="chevron-down" size={14} stroke={2} />
          {tabs.length > visibleTabCount && (
            <span className="tabular-nums sat-type-label font-semibold text-[var(--sat-accent-primary)]">
              {tabs.length - visibleTabCount}
            </span>
          )}
        </Button>
        {overflowOpen && (
          <Suspense fallback={null}>
            <TabOverflowMenu
              open={overflowOpen}
              onOpenChange={setOverflowOpen}
              anchor={overflowTriggerRef.current ?? undefined}
              tabs={tabs}
              onSelectTab={onSelectTab}
              isStacked={isStacked}
              onToggleStacked={onToggleStacked}
              actions={actions}
            />
          </Suspense>
        )}
      </div>
      {rightSlot}
    </div>
  );
}
