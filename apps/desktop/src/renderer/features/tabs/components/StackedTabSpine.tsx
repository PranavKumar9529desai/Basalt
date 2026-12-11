import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import {
  memo,
  type KeyboardEvent,
  type MouseEvent,
  type WheelEvent,
} from "react";

interface StackedTabSpineTab {
  id: string;
  title: string;
  isDirty?: boolean;
  isPinned?: boolean;
  isActive: boolean;
  viewType?: string;
}

export interface StackedTabSpineProps {
  tab: StackedTabSpineTab;
  paneId: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onWheel?: (event: WheelEvent<HTMLDivElement>) => void;
  className?: string;
}

export const StackedTabSpine = memo(function StackedTabSpine({
  tab,
  paneId,
  onSelect,
  onClose,
  onWheel,
  className,
}: StackedTabSpineProps) {
  const handleClick = () => {
    onSelect(tab.id);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(tab.id);
    }
  };

  const handleClose = (event: MouseEvent<HTMLElement>) => {
    event.stopPropagation();
    onClose(tab.id);
  };

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            role="tab"
            tabIndex={tab.isActive ? 0 : -1}
            aria-selected={tab.isActive}
            aria-label={tab.title || "Tab"}
            data-stacked-tab-id={tab.id}
            data-pane-id={paneId}
            data-active={tab.isActive ? "true" : "false"}
            className={cn(
              "sat-stacked-spine sticky top-0 bottom-0 z-10 w-[var(--sat-tab-stacked-header-width)] min-w-[var(--sat-tab-stacked-header-width)] max-w-[var(--sat-tab-stacked-header-width)] h-full flex flex-col items-center py-2.5 px-1 select-none cursor-pointer border-r border-[var(--sat-layout-border)] transition-colors bg-[var(--sat-editor-background)]",
              tab.isActive
                ? "text-[var(--sat-text-primary)] shadow-[-1px_0_0_0_var(--sat-layout-border),var(--sat-tab-stacked-shadow)] z-20"
                : "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] shadow-[-1px_0_0_0_var(--sat-layout-border),var(--sat-tab-stacked-shadow)]",
              className,
            )}
            onClick={handleClick}
            onKeyDown={handleKeyDown}
            onWheel={onWheel}
          >
            {/* 1. Top Close Button */}
            <Button
              type="button"
              variant="sat-ghost"
              size="icon-xs"
              className="h-6 w-6 p-0 shrink-0 flex items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
              aria-label={`Close ${tab.title || "tab"}`}
              onClick={handleClose}
              onPointerDown={(event) => event.stopPropagation()}
              onMouseDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <Icon name="x" size={14} aria-hidden="true" />
            </Button>

            {/* 2. Note / View Icon */}
            <div className="mt-1 shrink-0 flex items-center justify-center text-[var(--sat-text-muted)]">
              <Icon name="file-text" size={16} stroke={2} aria-hidden="true" />
            </div>

            {/* 3. Vertical Title starting near top */}
            <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-start overflow-hidden pt-2 pb-1">
              <span className="[writing-mode:vertical-lr] [text-orientation:sideways] whitespace-nowrap overflow-hidden text-ellipsis sat-type-body font-normal select-none text-start">
                {tab.title}
              </span>
            </div>

            {/* 4. Bottom Dirty Indicator */}
            {tab.isDirty && (
              <div className="shrink-0 pb-2 flex items-center justify-center">
                {/* eslint-disable jsx-a11y/prefer-tag-over-role -- the dirty dot is a styled status span, not an image; role=img is what lets its aria-label announce */}
                <span
                  role="img"
                  className="h-1.5 w-1.5 rounded-full bg-[var(--sat-accent-primary)] shrink-0"
                  aria-label="Unsaved changes"
                />
                {/* eslint-enable jsx-a11y/prefer-tag-over-role */}
              </div>
            )}
          </div>
        }
      />
      <TooltipContent side="right">{tab.title}</TooltipContent>
    </Tooltip>
  );
});
