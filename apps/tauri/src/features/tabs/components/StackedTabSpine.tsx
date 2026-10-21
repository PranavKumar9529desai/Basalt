import { IconFileText, IconPin, IconX } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { cn } from "@workspace/ui/lib/utils";
import {
  memo,
  type KeyboardEvent,
  type MouseEvent,
  type WheelEvent,
} from "react";

export interface StackedTabSpineTab {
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

  const handleClose = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    onClose(tab.id);
  };

  return (
    <div
      role="tab"
      tabIndex={tab.isActive ? 0 : -1}
      aria-selected={tab.isActive}
      aria-label={tab.title || "Tab"}
      data-stacked-tab-id={tab.id}
      data-pane-id={paneId}
      data-active={tab.isActive ? "true" : "false"}
      className={cn(
        "sat-stacked-spine sticky top-0 bottom-0 z-10 w-10 min-w-10 max-w-10 h-full flex flex-col items-center py-2.5 px-1 select-none cursor-pointer border-r border-[var(--sat-layout-border)] transition-colors",
        tab.isActive
          ? "bg-[var(--sat-editor-background)] text-[var(--sat-text-primary)] shadow-[-2px_0_0_0_var(--sat-accent-primary),-8px_0_16px_0_rgba(0,0,0,0.12)] z-20"
          : "bg-[var(--sat-surface-2)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] shadow-[-1px_0_0_0_var(--sat-layout-border)]",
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
        <IconX size={14} aria-hidden="true" />
      </Button>

      {/* 2. Note / View Icon */}
      <div className="mt-1 shrink-0 flex items-center justify-center text-[var(--sat-text-muted)]">
        <IconFileText size={15} stroke={1.75} aria-hidden="true" />
      </div>

      {/* 3. Vertical Title reading downwards from top */}
      <div className="flex-1 min-h-0 w-full flex justify-start items-center overflow-hidden my-2">
        <span
          className="[writing-mode:vertical-lr] [text-orientation:sideways] whitespace-nowrap overflow-hidden text-ellipsis text-[13px] font-normal tracking-[0.01em] select-none text-start max-h-full"
          title={tab.title}
        >
          {tab.title}
        </span>
      </div>

      {/* 4. Bottom Indicators: Pin / Dirty */}
      <div className="shrink-0 flex flex-col items-center gap-1.5 pb-1">
        {tab.isPinned && (
          <span
            className="text-[var(--sat-accent-primary)] flex items-center justify-center shrink-0"
            title="Pinned"
            aria-label="Pinned tab"
          >
            <IconPin size={12} aria-hidden="true" />
          </span>
        )}

        {tab.isDirty && (
          <span
            className="h-1.5 w-1.5 rounded-full bg-[var(--sat-accent-primary)] shrink-0"
            title="Unsaved changes"
            aria-label="Unsaved changes"
          />
        )}
      </div>
    </div>
  );
});
