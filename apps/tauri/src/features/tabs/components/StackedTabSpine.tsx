import { IconPin, IconX } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { cn } from "@workspace/ui/lib/utils";
import {
  memo,
  type KeyboardEvent,
  type MouseEvent,
} from "react";

export interface StackedTabSpineTab {
  id: string;
  title: string;
  isDirty?: boolean;
  isPinned?: boolean;
  isActive: boolean;
}

export interface StackedTabSpineProps {
  tab: StackedTabSpineTab;
  paneId: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  className?: string;
}

export const StackedTabSpine = memo(function StackedTabSpine({
  tab,
  paneId,
  onSelect,
  onClose,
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
        "sat-stacked-spine sticky top-0 bottom-0 z-10 w-10 min-w-10 max-w-10 flex flex-col items-center py-2 gap-2 select-none cursor-pointer [writing-mode:vertical-lr] [text-orientation:sideways] border-r border-[var(--sat-layout-border)] transition-colors",
        tab.isActive
          ? "bg-[var(--sat-editor-background)] text-[var(--sat-text-primary)] shadow-[-2px_0_0_0_var(--sat-accent-primary),-8px_0_16px_0_rgba(0,0,0,0.12)] z-20"
          : "bg-[var(--sat-surface-2)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] shadow-[-1px_0_0_0_var(--sat-layout-border)]",
        className,
      )}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      <Button
        type="button"
        variant="sat-ghost"
        size="icon-xs"
        className="h-6 w-6 p-0 flex items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
        aria-label={`Close ${tab.title || "tab"}`}
        onClick={handleClose}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <IconX size={14} aria-hidden="true" />
      </Button>

      <span className="flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-[13px] font-medium tracking-[0.01em]" title={tab.title}>
        {tab.title}
      </span>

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
  );
});
