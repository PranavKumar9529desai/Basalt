import { Icon } from "@workspace/ui/components/icons";
import type { ReactNode } from "react";
import { useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";
import { FileIcon } from "@workspace/ui/components/file-tree";
import { cn } from "@workspace/ui/lib/utils";
import type { TabData } from "./types";

export interface TabOverflowMenuAction {
  id: string;
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
}

export interface TabOverflowMenuProps {
  tabs: TabData[];
  /** How many tabs are visible in the strip; the rest live in this menu. */
  visibleTabCount: number;
  onSelectTab?: (tabId: string) => void;
  isStacked?: boolean;
  onToggleStacked?: () => void;
  /** Pane-scoped actions (split, …) shown above the tab list. */
  actions?: TabOverflowMenuAction[];
}

export function TabOverflowMenu({
  tabs,
  visibleTabCount,
  onSelectTab,
  isStacked,
  onToggleStacked,
  actions,
}: TabOverflowMenuProps) {
  const [open, setOpen] = useState(false);
  const hasActions = Boolean(actions?.length) || Boolean(onToggleStacked);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            aria-label="Show all tabs"
            className="flex h-full items-center gap-1 px-1.5 sat-type-compact font-medium text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)]"
          >
            <Icon name="chevron-down" size={14} stroke={2} />
            {tabs.length > visibleTabCount && (
              <span className="tabular-nums sat-type-label font-semibold text-[var(--sat-accent-primary)]">
                {tabs.length - visibleTabCount}
              </span>
            )}
          </Button>
        }
      />
      <PopoverContent
        align="end"
        sideOffset={4}
        className="w-72 overflow-hidden rounded-lg p-1"
      >
        {hasActions && (
          <div className="border-b border-[var(--sat-layout-border)] p-1 mb-1">
            {(actions ?? []).map((action) => (
              <Button
                key={action.id}
                type="button"
                variant="ghost"
                onClick={() => {
                  action.onSelect();
                  setOpen(false);
                }}
                className="w-full justify-start cursor-pointer sat-type-compact"
              >
                {action.icon}
                {action.label}
              </Button>
            ))}
            {onToggleStacked && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  onToggleStacked();
                  setOpen(false);
                }}
                className="w-full justify-start cursor-pointer sat-type-compact"
              >
                <Icon name="stack2" size={14} stroke={2} />
                {isStacked ? "Unstack tabs" : "Stack tabs"}
              </Button>
            )}
          </div>
        )}
        {tabs.length > 0 ? (
          tabs.map((tab) => (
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
                tab.isActive &&
                  "bg-[var(--sat-accent-primary)]/10 text-[var(--sat-accent-primary)]",
              )}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2 sat-type-compact text-left">
                {tab.icon ?? tab.menuIcon ?? (tab.isFile ? <FileIcon /> : null)}
                <span className="truncate">{tab.title}</span>
              </span>
              {tab.isDirty && (
                <span
                  aria-hidden="true"
                  className="ml-2 inline-block h-1.5 w-1.5 rounded-full shrink-0 bg-[var(--sat-accent-primary)]"
                />
              )}
            </Button>
          ))
        ) : (
          <div className="px-3 py-4 text-center sat-type-compact text-[var(--sat-text-muted)]">
            No open tabs
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
