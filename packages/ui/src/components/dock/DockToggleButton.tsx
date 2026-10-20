import { memo } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { cn } from "@workspace/ui/lib/utils";

export interface DockToggleButtonProps {
  side: "left" | "right";
  collapsed: boolean;
  onToggle: () => void;
  className?: string;
}

/**
 * DockToggleButton — Obsidian-identical dock toggle button (ADR-043).
 *
 * Renders Obsidian's signature rounded window frame with an inner vertical
 * indicator bar that expands when the dock is open and shrinks when collapsed.
 * When `side === "right"`, the icon is mirrored horizontally (`-scale-x-100`).
 */
export const DockToggleButton = memo(function DockToggleButton({
  side,
  collapsed,
  onToggle,
  className,
}: DockToggleButtonProps) {
  const label =
    side === "left"
      ? collapsed
        ? "Expand left dock"
        : "Collapse left dock"
      : collapsed
        ? "Expand right dock"
        : "Collapse right dock";

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={label}
            aria-pressed={!collapsed}
            onClick={onToggle}
            className={cn(
              "h-7 w-7 shrink-0 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] rounded-[4px] transition-colors",
              className,
            )}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className={cn(
                "transition-transform duration-150",
                side === "right" && "-scale-x-100",
              )}
            >
              {/* Outer frame */}
              <rect
                x="2"
                y="3"
                width="20"
                height="18"
                rx="3.5"
                fill="none"
                stroke="currentColor"
              />
              {/* Inner dock strip: width changes when open vs collapsed */}
              <rect
                x="5"
                y="6"
                width={collapsed ? 2.5 : 5.5}
                height="12"
                rx="1.25"
                fill="currentColor"
                stroke="none"
                className="transition-all duration-150"
              />
            </svg>
          </Button>
        }
      />
      <TooltipContent side="bottom">
        <span>{label}</span>
      </TooltipContent>
    </Tooltip>
  );
});
