/**
 * DockGroupStrip — icon-only tab strip for a side-dock group (ADR-051).
 *
 * Presentational primitive: renders one icon button per dock tab, activates
 * on click, shows a pin indicator, and overflows surplus tabs into a "more"
 * dropdown. The active view's header actions are passed through the
 * `actions` slot. Colors are `--sat-*` tokens; layout is Tailwind only.
 */
import { IconDotsVertical } from "@tabler/icons-react";
import { memo } from "react";
import type { ReactNode } from "react";
import { cn } from "@workspace/ui/lib/utils";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

export interface DockGroupTabItem {
  id: string;
  label: string;
  icon: ReactNode;
  active: boolean;
  pinned: boolean;
}

export interface DockGroupStripProps {
  tabs: DockGroupTabItem[];
  /** Rendered at the strip's right edge (active view header actions). */
  actions?: ReactNode;
  onActivateTab: (id: string) => void;
  /** Max inline tabs before the remainder folds into the overflow dropdown. */
  maxVisible?: number;
}

const DockTabButton = memo(function DockTabButton({
  item,
  onActivateTab,
  tooltipSide = "bottom",
}: {
  item: DockGroupTabItem;
  onActivateTab: (id: string) => void;
  tooltipSide?: "top" | "right" | "bottom" | "left";
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="sat-ghost"
            size="icon"
            aria-label={item.label}
            aria-current={item.active ? "true" : undefined}
            onClick={() => onActivateTab(item.id)}
            className={cn(
              "relative h-7 w-7 rounded",
              item.active
                ? "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
                : "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
            )}
          >
            {item.icon}
            {item.pinned ? (
              <span
                className="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-[var(--sat-accent-primary)]"
                aria-hidden="true"
              />
            ) : null}
          </Button>
        }
      >
        {item.icon}
      </TooltipTrigger>
      <TooltipContent side={tooltipSide}>
        <span className="text-xs">{item.label}</span>
      </TooltipContent>
    </Tooltip>
  );
});

export const DockGroupStrip = memo(function DockGroupStrip({
  tabs,
  actions,
  onActivateTab,
  maxVisible = 8,
}: DockGroupStripProps) {
  const inline = tabs.slice(0, maxVisible);
  const overflow = tabs.slice(maxVisible);

  return (
    <div className="flex h-10 shrink-0 items-center gap-0.5 bg-[var(--sat-surface-2)] px-1.5">
      {inline.map((item) => (
        <DockTabButton
          key={item.id}
          item={item}
          onActivateTab={onActivateTab}
        />
      ))}
      {overflow.length > 0 ? (
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger
              render={
                <DropdownMenuTrigger
                  render={<Button type="button" variant="sat-ghost" size="icon" className="h-7 w-7 rounded" aria-label="More dock tabs" />}
                >
                  <IconDotsVertical size={14} stroke={1.5} />
                </DropdownMenuTrigger>
              }
            >
              <IconDotsVertical size={14} stroke={1.5} />
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <span className="text-xs">More dock tabs</span>
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="start" side="bottom">
            {overflow.map((item) => (
              <DropdownMenuItem
                key={item.id}
                onSelect={() => onActivateTab(item.id)}
              >
                <span className="mr-2 flex size-4 shrink-0 items-center justify-center opacity-90">
                  {item.icon}
                </span>
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      <div className="ml-auto flex items-center">{actions}</div>
    </div>
  );
});