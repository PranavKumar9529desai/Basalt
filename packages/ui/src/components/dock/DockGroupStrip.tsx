/**
 * DockGroupStrip — icon-only tab strip for a side-dock group (ADR-043).
 *
 * Presentational primitive: renders one icon button per dock tab, activates
 * on click, shows a pin indicator, and overflows surplus tabs into a "more"
 * dropdown. The active view's header actions are passed through the
 * `actions` slot. Colors are `--sat-*` tokens; layout is Tailwind only.
 */
import { Icon } from "@workspace/ui/components/icons";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "../ui/context-menu";
import { Fragment, memo, useEffect, useRef, useState } from "react";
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
import { TAB_STRIP_CLASS, TAB_IDLE_CLASS } from "../tabs/tab-styles";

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
  /** Leading edge content (macOS traffic-light inset when this is the top-left cell). */
  leading?: ReactNode;
  /** Trailing controls after the spacer (the right-dock toggle + caption inset). */
  trailing?: ReactNode;
  onActivateTab: (id: string) => void;
  /** Max inline tabs before the remainder folds into the overflow dropdown. */
  maxVisible?: number;
  /** Emits data-dock-group-id / data-dock-tab-id for the app-level drag. */
  groupId?: string;
  /** Renders an accent caret before the tab at this gap index (0-based). */
  caretIndex?: number | null;
  /** Dims this tab's button while it is being dragged. */
  draggingTabId?: string;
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
        "basalt-no-drag-region relative flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] self-center",
        dragging && "opacity-40",
        item.active
          ? "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
          : TAB_IDLE_CLASS,
      )}
    >
      {item.icon}
      {item.pinned ? (
        <Icon name="pin"
          size={9}
          stroke={2.5}
          aria-hidden="true"
          className="absolute right-0 top-0 text-[var(--sat-accent-primary)]"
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
          <span className="sat-type-compact">{item.label}</span>
        </TooltipContent>
      </Tooltip>
    );
  }

  return (
    <ContextMenu>
      <Tooltip>
        <ContextMenuTrigger render={trigger}>{item.icon}</ContextMenuTrigger>
        <TooltipContent side={tooltipSide}>
          <span className="sat-type-compact">{item.label}</span>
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
                    onClick={child.onSelect}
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
              onClick={entry.onSelect}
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
  leading,
  trailing,
  onActivateTab,
  maxVisible = 8,
  groupId,
  caretIndex = null,
  draggingTabId,
  className,
}: DockGroupStripProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const leadingRef = useRef<HTMLDivElement>(null);
  const trailingRef = useRef<HTMLDivElement>(null);
  const [fitCount, setFitCount] = useState(maxVisible);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let padding: number | null = null;
    let gap: number | null = null;
    let frame = 0;
    const apply = () => {
      frame = 0;
      // No layout information (tests/jsdom, or before the first paint):
      // fall back to the declared maxVisible instead of collapsing to one tab.
      if (el.clientWidth === 0) {
        setFitCount((current) => (current === maxVisible ? current : maxVisible));
        return;
      }
      if (padding === null || gap === null) {
        const style = getComputedStyle(el);
        padding =
          parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
        gap = parseFloat(style.columnGap) || 0;
      }
      const reserved =
        (leadingRef.current?.offsetWidth ?? 0) +
        (trailingRef.current?.offsetWidth ?? 0);
      const available = el.clientWidth - padding - reserved;
      // 28px box + inter-tab gap; counting the box alone under-reports the
      // row width and lets the last icon slide under the trailing controls.
      const perTab = 28 + gap;
      const fits = Math.max(1, Math.floor(available / perTab));
      const next = Math.min(maxVisible, Math.max(1, fits));
      setFitCount((current) => (current === next ? current : next));
    };
    const schedule = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(apply);
    };
    apply();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [maxVisible, tabs.length]);

  // When width (not maxVisible) is the constraint, leave one slot for the
  // overflow trigger; when maxVisible is the constraint it already fits.
  const widthConstrained = fitCount < maxVisible && tabs.length > fitCount;
  const visibleCount = widthConstrained
    ? Math.max(1, fitCount - 1)
    : Math.min(tabs.length, fitCount);
  const inline = tabs.slice(0, visibleCount);
  const overflow = tabs.slice(visibleCount);

  return (
    <div
      ref={rootRef}
      data-dock-group-id={groupId}
      className={cn(
        TAB_STRIP_CLASS,
        "basalt-drag-region justify-start gap-0.5 px-2",
        className,
      )}
    >
      {leading ? (
        <div
          ref={leadingRef}
          data-header-slot="leading"
          className="flex shrink-0 self-stretch items-center"
        >
          {leading}
        </div>
      ) : null}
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
                      className="basalt-no-drag-region h-[35px] w-7 rounded-t-[10px] pb-1.5"
                      aria-label="More dock tabs"
                    />
                  }
                >
                  <Icon name="dots-vertical" size={14} stroke={2} />
                </DropdownMenuTrigger>
              }
            >
              <Icon name="dots-vertical" size={14} stroke={2} />
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <span className="sat-type-compact">More dock tabs</span>
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="start" side="bottom">
            {overflow.map((item) => (
              <DropdownMenuItem
                key={item.id}
                onClick={() => onActivateTab(item.id)}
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
        aria-hidden="true"
        data-header-slot="spacer"
        className="basalt-drag-region min-w-0 flex-1 self-stretch"
      />
      {trailing ? (
        <div
          ref={trailingRef}
          data-header-slot="trailing"
          className="flex shrink-0 self-stretch items-center"
        >
          {trailing}
        </div>
      ) : null}
    </div>
  );
});
