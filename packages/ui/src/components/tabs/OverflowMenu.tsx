import { IconChevronDown, IconStack2 } from "@tabler/icons-react";
import { useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";
import { FileIcon } from "@workspace/ui/components/file-tree";
import { cn } from "@workspace/ui/lib/utils";
import type { TabItemData } from "./types";

export interface OverflowMenuProps {
  tabs: TabItemData[];
  /** How many tabs are visible in the strip; the rest live in this menu. */
  visibleTabCount: number;
  onSelectTab?: (tabId: string) => void;
  isStacked?: boolean;
  onToggleStacked?: () => void;
}

export function OverflowMenu({
  tabs,
  visibleTabCount,
  onSelectTab,
  isStacked,
  onToggleStacked,
}: OverflowMenuProps) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            aria-label="Show all tabs"
            className="flex h-full items-center gap-1 px-1.5 text-xs font-medium text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)]"
          >
            <IconChevronDown size={14} stroke={2} />
            {tabs.length > visibleTabCount && (
              <span className="tabular-nums text-[11px] font-semibold text-[var(--sat-accent-primary)]">
                {tabs.length - visibleTabCount}
              </span>
            )}
          </Button>
        }
      />
      <PopoverContent align="end" sideOffset={4} className="w-72 overflow-hidden rounded-lg p-1">
        {onToggleStacked && (
          <div className="border-b border-[var(--sat-layout-border)] p-1 mb-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                onToggleStacked();
                setOpen(false);
              }}
              className="w-full justify-start cursor-pointer text-xs"
            >
              <IconStack2 size={14} stroke={1.75} />
              {isStacked ? "Unstack tabs" : "Stack tabs"}
            </Button>
          </div>
        )}
        {tabs.length > 0 ? tabs.map((tab) => (
          <Button
            key={tab.id}
            type="button"
            variant="ghost"
            onClick={() => {
              onSelectTab?.(tab.id);
              setOpen(false);
            }}
            className={cn(
              "w-full justify-start cursor-pointer",
              tab.isActive && "bg-[var(--sat-accent-primary)]/10 text-[var(--sat-accent-primary)]",
            )}
          >
            <span className="flex min-w-0 flex-1 items-center gap-2 text-xs text-left">
              {tab.icon ?? (tab.isFile ? <FileIcon /> : null)}
              <span className="truncate">{tab.title}</span>
            </span>
            {tab.isDirty && <span aria-hidden="true" className="ml-2 inline-block h-1.5 w-1.5 rounded-full shrink-0 bg-[var(--sat-accent-primary)]" />}
          </Button>
        )) : (
          <div className="px-3 py-4 text-center text-xs text-[var(--sat-text-muted)]">No open tabs</div>
        )}
      </PopoverContent>
    </Popover>
  );
}
