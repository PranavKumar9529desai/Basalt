import { IconChevronDown } from "@tabler/icons-react";
import { useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@workspace/ui/components/ui/command";
import { cn } from "@workspace/ui/lib/utils";
import type { TabItemData } from "./types";

export interface OverflowMenuProps {
  tabs: TabItemData[];
  /** How many tabs are visible in the strip; the rest live in this menu. */
  visibleTabCount: number;
  onSelectTab?: (tabId: string) => void;
}

// OverflowMenu — the chevron trigger plus the anchored dropdown listing
// hidden tabs. Open/close/position state owned by the shadcn Popover root.
export function OverflowMenu({
  tabs,
  visibleTabCount,
  onSelectTab,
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
            {tabs.length > visibleTabCount ? (
              <span className="tabular-nums text-[11px] font-semibold text-[var(--sat-accent-primary)]">
                {tabs.length - visibleTabCount}
              </span>
            ) : null}
          </Button>
        }
      />
      <PopoverContent
        align="end"
        sideOffset={4}
        className="w-72 overflow-hidden rounded-lg p-0"
      >
        <Command className="bg-transparent">
          <CommandList>
            {tabs.length > 0 ? (
              <CommandGroup>
                {tabs.map((tab) => (
                  <CommandItem
                    key={tab.id}
                    value={`${tab.title} ${tab.id}`}
                    onSelect={() => {
                      onSelectTab?.(tab.id);
                      setOpen(false);
                    }}
                    className={cn(
                      "cursor-pointer",
                      tab.isActive &&
                        "bg-[var(--sat-accent-primary)]/10 text-[var(--sat-accent-primary)]",
                    )}
                  >
                    <span className="truncate flex-1 text-sm">{tab.title}</span>
                    {tab.isDirty && (
                      <span
                        aria-hidden="true"
                        className="ml-2 inline-block h-1.5 w-1.5 rounded-full shrink-0 bg-[var(--sat-accent-primary)]"
                      />
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : (
              <div className="px-3 py-4 text-center text-xs text-[var(--sat-text-muted)]">
                No open tabs
              </div>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
