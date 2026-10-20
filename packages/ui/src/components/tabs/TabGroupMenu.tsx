import {
  IconBookmark,
  IconCheck,
  IconChevronDown,
  IconFileText,
  IconStack2,
  IconX,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import type { TabItemData } from "./types";

export interface TabGroupMenuProps {
  tabs: TabItemData[];
  onSelectTab?: (tabId: string) => void;
  onCloseAllTabs?: () => void;
  onBookmarkTabs?: () => void;
  onToggleStack?: () => void;
  isStacked?: boolean;
  className?: string;
}

/**
 * TabGroupMenu — Obsidian-style tab group menu (ADR-025 parity).
 * Triggered by the chevron-down icon on the tab bar. Provides:
 * - Stack / Unstack tabs
 * - Bookmark tabs
 * - Close all (non-pinned tabs)
 * - Full list of open tabs with checkmark on the active tab
 */
export function TabGroupMenu({
  tabs,
  onSelectTab,
  onCloseAllTabs,
  onBookmarkTabs,
  onToggleStack,
  isStacked = false,
  className,
}: TabGroupMenuProps) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Tab list and group actions"
                  className={cn(
                    "h-6 w-6 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
                    className,
                  )}
                >
                  <IconChevronDown size={14} stroke={2} />
                </Button>
              }
            />
          }
        />
        <TooltipContent side="bottom">
          <span>Tab list and actions</span>
        </TooltipContent>
      </Tooltip>

      <DropdownMenuContent align="end" className="w-64 max-h-80 overflow-y-auto p-1">
        <DropdownMenuItem
          onClick={() => onToggleStack?.()}
          className="flex items-center gap-2"
        >
          <IconStack2 size={14} stroke={1.5} />
          <span>{isStacked ? "Unstack tabs" : "Stack tabs"}</span>
        </DropdownMenuItem>

        {onBookmarkTabs ? (
          <DropdownMenuItem
            onClick={() => onBookmarkTabs()}
            className="flex items-center gap-2"
          >
            <IconBookmark size={14} stroke={1.5} />
            <span>
              {tabs.length > 1
                ? `Bookmark ${tabs.length} tabs...`
                : "Bookmark tab..."}
            </span>
          </DropdownMenuItem>
        ) : null}

        {onCloseAllTabs ? (
          <DropdownMenuItem
            onClick={() => onCloseAllTabs()}
            className="flex items-center gap-2"
          >
            <IconX size={14} stroke={1.5} />
            <span>Close all</span>
          </DropdownMenuItem>
        ) : null}

        <DropdownMenuSeparator />

        {tabs.length > 0 ? (
          tabs.map((tab) => (
            <DropdownMenuItem
              key={tab.id}
              onClick={() => onSelectTab?.(tab.id)}
              className={cn(
                "flex items-center justify-between gap-2",
                tab.isActive &&
                  "bg-[var(--sat-accent-primary)]/10 text-[var(--sat-accent-primary)]",
              )}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="shrink-0 text-[var(--sat-text-muted)]">
                  {tab.icon ?? <IconFileText size={14} stroke={1.5} />}
                </span>
                <span className="truncate text-xs">{tab.title}</span>
              </div>
              {tab.isActive ? (
                <IconCheck
                  size={14}
                  stroke={2}
                  className="shrink-0 text-[var(--sat-accent-primary)]"
                />
              ) : null}
            </DropdownMenuItem>
          ))
        ) : (
          <div className="px-3 py-2 text-center text-xs text-[var(--sat-text-muted)]">
            No open tabs
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Backward-compatible alias for existing imports
export { TabGroupMenu as OverflowMenu };
export type { TabGroupMenuProps as OverflowMenuProps };
