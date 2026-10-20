import { IconPlus } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import type { DragEvent, MouseEvent, PointerEvent, ReactNode, WheelEvent } from "react";
import { memo, useCallback, useEffect, useRef } from "react";
import { TabGroupMenu } from "./TabGroupMenu";
import { TabItem } from "./TabItem";
import type { TabItemData } from "./types";
import { useTabChrome } from "./useTabChrome";
import { useTabDragDrop } from "./useTabDragDrop";
export interface TabsBarProps {
  tabs: TabItemData[];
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
  leftSlot?: ReactNode;
  rightSlot?: ReactNode;
  className?: string;
  onNewTab?: () => void;
  onCloseAllTabs?: () => void;
}

// TabItemCell wraps TabItem with a stable elementRef callback so that
// React.memo on TabItem is not defeated by a new inline function every
// render. All other event handlers pass through as stable references.
interface TabItemCellProps {
  tab: TabItemData;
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

const TabItemCell = memo(function TabItemCell({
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
}: TabItemCellProps) {
  const elementRef = useCallback(
    (el: HTMLDivElement | null) => setTabRef(tab.id, el),
    [tab.id, setTabRef],
  );

  return (
    <TabItem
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

export function TabsBar({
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
  className,
  onNewTab,
  onCloseAllTabs,
}: TabsBarProps) {
  const dropdownWrapperRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const { chrome, setTabRef, recalcChrome } = useTabChrome(
    tabs,
    containerRef,
    tabRefs,
  );

  // Horizontal mouse wheel scrolling for overflowing tabs (Obsidian algorithm)
  const handleWheel = useCallback((e: WheelEvent<HTMLDivElement>) => {
    if (e.deltaX || e.deltaY) {
      const el = e.currentTarget;
      el.scrollLeft +=
        Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      e.preventDefault();
    }
  }, []);

  // Keep active tab smoothly scrolled into view when switching tabs
  const activeTabId = tabs.find((t) => t.isActive)?.id;
  useEffect(() => {
    if (!activeTabId) return;
    const el = tabRefs.current.get(activeTabId);
    if (el) {
      el.scrollIntoView?.({ behavior: "smooth", block: "nearest", inline: "nearest" });
    }
  }, [activeTabId]);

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
      data-tauri-drag-region=""
      aria-label="Open tabs"
      tabIndex={-1}
      // No z-index here: the bar background must stay BELOW the shell's
      // HeaderBandRule (z-10), while the active tab and chrome nubs (z-20)
      // carve through it. A z-index on this root would lift the opaque
      // background above the line and hide it.
      className={cn(
        "relative flex h-9 items-end gap-0 bg-[var(--sat-surface-2)] px-2",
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
      {leftSlot ? <div className="shrink-0">{leftSlot}</div> : null}

      {/* Tab strip: horizontal wheel scrolling, auto-fit tabs */}
      <div
        ref={containerRef}
        onWheel={handleWheel}
        onScroll={recalcChrome}
        className="relative flex h-[calc(100%+2px)] flex-[0_1_auto] shrink min-w-0 max-w-full items-end overflow-x-auto overflow-y-hidden [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
      >
        <div className="flex h-full w-max min-w-full items-end gap-0 px-2">
          {tabs.map((tab) => (
            <TabItemCell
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
            />
          ))}
        </div>
        {/* Chrome — tab separators and active-tab melt */}
        <div className="pointer-events-none absolute inset-0 z-20">
          {chrome.separatorXs.map((x, idx) => (
            <span
              key={`sep-${idx}-${x}`}
              aria-hidden="true"
              className="absolute top-[46%] h-4 w-px -translate-y-1/2 bg-[var(--sat-layout-divider,var(--sat-layout-border))]"
              style={{ left: `${x}px` }}
            />
          ))}
          {chrome.activeLeft !== null && chrome.activeWidth > 0 ? (
            <span
              aria-hidden="true"
              className="absolute bottom-0 h-[1.5px] bg-[var(--sat-editor-background)]"
              style={{ left: chrome.activeLeft, width: chrome.activeWidth }}
            />
          ) : null}
        </div>
      </div>

      {/* "+" New tab button, immediately adjacent to the tabs */}
      {onNewTab ? (
        <div className="shrink-0 flex items-center self-center px-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={onNewTab}
                  aria-label="New tab"
                  className="h-6 w-6 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
                >
                  <IconPlus size={14} stroke={2} />
                </Button>
              }
            />
            <TooltipContent side="bottom">
              <span>New tab</span>
            </TooltipContent>
          </Tooltip>
        </div>
      ) : null}

      {/* Spacer: flex-grow fills all empty space, drag region */}
      <div
        data-tauri-drag-region=""
        className="flex-1 min-w-[8px] h-full"
        aria-hidden="true"
        onDragOver={(event) => {
          const last = tabs[tabs.length - 1];
          if (!last || !event.dataTransfer.types.includes("application/x-basalt-tab")) return;
          event.preventDefault();
          event.stopPropagation();
          const indicator = dropIndicatorRef.current;
          if (indicator?.tabId !== last.id || indicator?.edge !== "right") {
            setDropIndicatorBoth({ tabId: last.id, edge: "right" });
          }
        }}
        onDrop={(event) => {
          const last = tabs[tabs.length - 1];
          if (
            !last ||
            !event.dataTransfer.types.includes("application/x-basalt-tab")
          ) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          setDropIndicatorBoth(null);
          onTabDrop?.(last.id, event as unknown as DragEvent<HTMLElement>, "right");
        }}
      />

      {/* End controls: TabGroupMenu chevron dropdown + rightSlot */}
      <div
        ref={dropdownWrapperRef}
        className="shrink-0 self-stretch flex items-center gap-1 pl-1"
      >
        <TabGroupMenu
          tabs={tabs}
          onSelectTab={onSelectTab}
          onCloseAllTabs={onCloseAllTabs}
        />
        {rightSlot ? (
          <>
            <div className="w-px h-4 self-center bg-[var(--sat-layout-divider,var(--sat-layout-border))]" />
            <div className="shrink-0 self-stretch flex items-center">
              {rightSlot}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
