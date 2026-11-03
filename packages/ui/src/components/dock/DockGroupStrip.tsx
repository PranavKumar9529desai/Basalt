/**
 * DockGroupStrip — icon-only tab strip for a side-dock group (ADR-043).
 *
 * Presentational primitive: renders one icon button per dock tab, activates
 * on click, shows a pin indicator, and overflows surplus tabs into a "more"
 * dropdown. The active view's header actions are passed through the
 * `actions` slot. Colors are `--sat-*` tokens; layout is Tailwind only.
 */
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "../ui/context-menu";
import { IconDotsVertical } from "@tabler/icons-react";
import { Fragment, memo } from "react";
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

export interface DockTabMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  onSelect?: () => void;
}

export interface DockTabSubmenu {
  id: string;
  label: string;
  disabled?: boolean;
  submenu: DockTabMenuItem[];
}

export type DockTabMenuEntry = DockTabMenuItem | DockTabSubmenu;

export interface DockGroupTabItem {
  id: string;
  label: string;
  icon: ReactNode;
  active: boolean;
  pinned: boolean;
  /** Right-click menu entries (absent → no context menu). */
  menuItems?: DockTabMenuEntry[];
}

export interface DockGroupStripProps {
  tabs: DockGroupTabItem[];
  /** Rendered at the strip's right edge (active view header actions). */
  actions?: ReactNode;
  onActivateTab: (id: string) => void;
  /** Max inline tabs before the remainder folds into the overflow dropdown. */
  maxVisible?: number;
  /** Emits data-dock-group-id / data-dock-tab-id for the app-level drag. */
  groupId?: string;
  /** Renders an accent caret before the tab at this gap index (0-based). */
  caretIndex?: number | null;
  /** Dims this tab's button while it is being dragged. */
  draggingTabId?: string;
  /** Keeps left-dock actions beside the active view icon, like Obsidian. */
  actionsAlign?: "start" | "end";
  className?: string;
}

const DockTabButton = memo(function DockTabButton({
  item,
  onActivateTab,
  tooltipSide = "bottom",
  dragging = false,
}: {
  item: DockGroupTabItem;
  onActivateTab: (id: string) => void;
  tooltipSide?: "top" | "right" | "bottom" | "left";
  dragging?: boolean;
}) {
  const button = (
    <Button
      type="button"
      variant="sat-ghost"
      size="icon"
      data-dock-tab-id={item.id}
      aria-label={item.label}
      aria-current={item.active ? "true" : undefined}
      onClick={() => onActivateTab(item.id)}
      className={cn(
        "relative h-7 w-7 rounded",
        dragging && "opacity-40",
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
  );

  const trigger = <TooltipTrigger render={button}>{item.icon}</TooltipTrigger>;

  const menu = item.menuItems;
  if (!menu?.length) {
    return (
      <Tooltip>
        {trigger}
        <TooltipContent side={tooltipSide}>
          <span className="text-xs">{item.label}</span>
        </TooltipContent>
      </Tooltip>
    );
  }

  return (
    <ContextMenu>
      <Tooltip>
        <ContextMenuTrigger render={trigger}>{item.icon}</ContextMenuTrigger>
        <TooltipContent side={tooltipSide}>
          <span className="text-xs">{item.label}</span>
        </TooltipContent>
      </Tooltip>
      <ContextMenuContent align="start" className="min-w-44">
        {menu.map((entry) =>
          "submenu" in entry ? (
            <ContextMenuSub key={entry.id}>
              <ContextMenuSubTrigger disabled={entry.disabled}>
                {entry.label}
              </ContextMenuSubTrigger>
              <ContextMenuSubContent>
                {entry.submenu.map((child) => (
                  <ContextMenuItem
                    key={child.id}
                    disabled={child.disabled}
                    onSelect={child.onSelect}
                  >
                    {child.label}
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
          ) : (
            <ContextMenuItem
              key={entry.id}
              disabled={entry.disabled}
              onSelect={entry.onSelect}
            >
              {entry.label}
            </ContextMenuItem>
          ),
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
});

function CaretMarker() {
  return (
    <span
      aria-hidden="true"
      className="h-5 w-0.5 shrink-0 rounded-full bg-[var(--sat-accent-primary)]"
    />
  );
}

export const DockGroupStrip = memo(function DockGroupStrip({
  tabs,
  actions,
  onActivateTab,
  maxVisible = 8,
  groupId,
  caretIndex = null,
  draggingTabId,
  actionsAlign = "end",
  className,
}: DockGroupStripProps) {
  const inline = tabs.slice(0, maxVisible);
  const overflow = tabs.slice(maxVisible);

  return (
    <div
      data-dock-group-id={groupId}
      className={cn("flex h-10 shrink-0 items-center gap-0.5 bg-[var(--sat-surface-2)] px-1.5", className)}
    >
      {inline.map((item, index) => (
        <Fragment key={item.id}>
          {index === caretIndex ? <CaretMarker /> : null}
          <DockTabButton
            item={item}
            onActivateTab={onActivateTab}
            dragging={item.id === draggingTabId}
          />
        </Fragment>
      ))}
      {overflow.length > 0 ? (
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger
              render={
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="sat-ghost"
                      size="icon"
                      className="h-7 w-7 rounded"
                      aria-label="More dock tabs"
                    />
                  }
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
      <div
        className={cn("flex items-center", actionsAlign === "end" && "ml-auto")}
      >
        {actions}
      </div>
    </div>
  );
});
