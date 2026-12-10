import { Icon } from "@workspace/ui/components/icons";
import "./tab-chrome.css";

import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import {
  memo,
  type DragEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { DropIndicator } from "./DropIndicator";
import { TAB_SHELL_CLASS } from "./tab-styles";
import type { TabData } from "./types";

export interface TabProps {
  tab: TabData;
  elementRef?: (el: HTMLDivElement | null) => void;
  onSelect?: (tabId: string) => void;
  onClose?: (tabId: string) => void;
  /** Clicking the pinned status glyph unpins, as in Obsidian. */
  onPinToggle?: (tabId: string) => void;
  onContextMenu?: (tabId: string, event: MouseEvent<HTMLDivElement>) => void;
  /** Which pane this pill belongs to, for pointer-drag hit-testing. */
  dataPaneId?: string;
  onPointerDown?: (tabId: string, event: PointerEvent<HTMLElement>) => void;
  onDragStart?: (tabId: string, event: DragEvent<HTMLElement>) => void;
  onDragOver?: (tabId: string, event: DragEvent<HTMLElement>) => void;
  onDrop?: (tabId: string, event: DragEvent<HTMLElement>) => void;
  onDragEnd?: (tabId: string, event: DragEvent<HTMLElement>) => void;
  showDropIndicator?: "left" | "right";
  hidden?: boolean;
  className?: string;
  /** Presentational-only pill for the closing overlay: no role or handlers. */
  presentational?: boolean;
}

export const Tab = memo(function Tab({
  tab,
  elementRef,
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
  className,
  presentational,
}: TabProps) {
  const canClose = presentational ? false : (tab.canClose ?? true);
  const shellClassName = cn(
    TAB_SHELL_CLASS,
    "sat-tab-shell basalt-no-drag-region group/item w-[200px] min-w-0 max-w-[320px] flex-[1_1_0] px-1 transition-colors select-none",
    tab.isActive
      ? "sat-tab-active z-20 text-[var(--sat-text-primary)]"
      : "z-10 border-transparent bg-transparent pt-[2px] pb-[4px]",
    className,
  );

  const content = (
    <>
      {showDropIndicator ? <DropIndicator edge={showDropIndicator} /> : null}

      <div
        data-disabled={tab.disabled ? "true" : undefined}
        className={cn(
          "sat-tab-inner flex h-full min-w-0 flex-1 items-center justify-start gap-0.5 px-1.5 transition-colors",
          tab.isActive
            ? "text-[var(--sat-text-primary)]"
            : "rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] group-hover/item:bg-[var(--sat-surface-3)] group-hover/item:text-[var(--sat-text-primary)]",
          tab.disabled && "cursor-not-allowed opacity-50",
        )}
      >
        {tab.icon}
        <span className="truncate text-[length:var(--sat-chrome-tab-font-size)] min-w-0 flex-1">
          {tab.title}
        </span>
        {tab.isPinned ? (
          presentational ? (
            <Icon name="pin" size={11} stroke={2.5} aria-hidden="true" />
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              draggable={false}
              aria-label={`Unpin tab "${tab.title}"`}
              className="h-4 w-4 min-w-4 shrink-0 rounded-sm p-0 text-[var(--sat-accent-primary)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
              onClick={(event) => {
                event.stopPropagation();
                onPinToggle?.(tab.id);
              }}
              onPointerDown={(event) => event.stopPropagation()}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <Icon name="pin" size={11} stroke={2.5} aria-hidden="true" />
            </Button>
          )
        ) : null}
        {tab.isDirty ? (
          <span
            aria-hidden="true"
            className="ml-1 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--sat-accent-primary)]"
          />
        ) : null}
        {canClose && !tab.isPinned ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            draggable={false}
            className={cn(
              "sat-tab-close relative z-10 shrink-0 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-4)] hover:text-[var(--sat-text-primary)]",
              !tab.isActive &&
                "opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100",
            )}
            onClick={(event) => {
              event.stopPropagation();
              onClose?.(tab.id);
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            aria-label={`Close tab "${tab.title}"`}
          >
            <Icon name="x" size={14} />
          </Button>
        ) : null}
      </div>
    </>
  );

  if (presentational) {
    return (
      <div
        aria-hidden="true"
        className={shellClassName}
        style={hidden ? { display: "none" } : undefined}
      >
        {content}
      </div>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            ref={elementRef}
            data-tab-id={tab.id}
            data-tab-pane-id={dataPaneId}
            role="tab"
            tabIndex={tab.disabled ? -1 : tab.isActive ? 0 : -1}
            aria-selected={tab.isActive}
            data-active={tab.isActive ? "true" : "false"}
            style={hidden ? { display: "none" } : undefined}
            className={shellClassName}
            onContextMenu={(event) => onContextMenu?.(tab.id, event)}
            onPointerDown={(event) => {
              onPointerDown?.(tab.id, event);
            }}
            draggable={false}
            onDragStart={(event) => onDragStart?.(tab.id, event)}
            onDragEnter={(event) => {
              event.preventDefault();
              onDragOver?.(tab.id, event);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              onDragOver?.(tab.id, event);
            }}
            onDrop={(event) => onDrop?.(tab.id, event)}
            onDragEnd={(event) => onDragEnd?.(tab.id, event)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                if (!tab.disabled) {
                  onSelect?.(tab.id);
                }
              }
            }}
            onClick={() => {
              if (!tab.disabled) {
                onSelect?.(tab.id);
              }
            }}
            onAuxClick={(event) => {
              // Obsidian closes a tab on middle-click; the close button is
              // hidden on pinned tabs, but middle-click still closes.
              if (event.button !== 1 || !canClose) return;
              event.preventDefault();
              onClose?.(tab.id);
            }}
          >
            {content}
          </div>
        }
      >
        <TooltipContent side="bottom">
          <span>{tab.title}</span>
        </TooltipContent>
      </TooltipTrigger>
    </Tooltip>
  );
});
