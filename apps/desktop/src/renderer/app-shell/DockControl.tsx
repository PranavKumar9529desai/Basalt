import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { useTabsStore } from "../features/tabs";
import { isMacPlatform } from "./WindowControls";

export type DockControlOwner = "pane" | "dock";

/**
 * The right-dock toggle, rendered by whichever header sits on the window's
 * trailing edge: the right dock's tab header while it is open, the top-right
 * pane header while it is closed (Obsidian's `updateFrameless`).
 */
export function RightDockControl({ owner }: { owner: DockControlOwner }) {
  const collapsed = useTabsStore((s) => s.docks.right?.collapsed ?? true);
  const ownsEdge = owner === "dock" ? !collapsed : collapsed;
  if (!ownsEdge) return null;
  return (
    <>
      <DockToggle side="right" collapsed={collapsed} className="w-[34px]" />
      <CaptionInset />
    </>
  );
}

/**
 * macOS overhangs the 44px ribbon with its traffic lights, so the left toggle
 * belongs to the left edge header; on Windows/Linux the ribbon's band cell
 * keeps it.
 */
export function LeftDockControl({ owner }: { owner: DockControlOwner }) {
  const collapsed = useTabsStore((s) => s.docks.left?.collapsed ?? false);
  if (!isMacPlatform()) return null;
  const ownsEdge = owner === "dock" ? !collapsed : collapsed;
  if (!ownsEdge) return null;
  return <DockToggle side="left" collapsed={collapsed} className="w-7" />;
}

function DockToggle({
  side,
  collapsed,
  className,
}: {
  side: "left" | "right";
  collapsed: boolean;
  className: string;
}) {
  const dockSetCollapsed = useTabsStore((s) => s.dockSetCollapsed);
  const label = collapsed ? `Expand ${side} dock` : `Collapse ${side} dock`;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="sat-ghost"
            size="icon-sm"
            aria-label={label}
            aria-pressed={!collapsed}
            data-workspace-control={`dock-${side}`}
            onClick={() => dockSetCollapsed(side, !collapsed)}
            className={`basalt-no-drag-region h-7 self-center text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] ${className}`}
          />
        }
      >
        <DockToggleIcon side={side} expanded={!collapsed} />
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <span>{label}</span>
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * One panel glyph whose inner bar widens when the dock is open (Obsidian's
 * `sidebar-toggle-button-icon`); the right side mirrors it.
 */
export function DockToggleIcon({
  side,
  expanded,
}: {
  side: "left" | "right";
  expanded: boolean;
}) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ transform: side === "right" ? "scale(-1, 1)" : undefined }}
    >
      <rect x="1" y="2" width="22" height="20" rx="4" />
      <rect
        x="4"
        y="5"
        height="14"
        rx="2"
        fill="currentColor"
        stroke="none"
        style={{
          width: expanded ? 5.8 : 2,
          transition: "width var(--sat-motion-fast) ease",
        }}
      />
    </svg>
  );
}

/**
 * Space for the frameless caption buttons, after the toggle in the header on
 * the window's trailing edge. macOS draws traffic lights on the left.
 */
export function CaptionInset() {
  if (isMacPlatform()) return null;
  return (
    <div
      aria-hidden="true"
      data-caption-inset=""
      className="basalt-drag-region h-full w-[var(--sat-chrome-caption-gutter)] shrink-0"
    />
  );
}

/**
 * macOS traffic lights overhang the 44px ribbon by 36px. The top-left header
 * reserves that strip (Obsidian's `mod-top-left-space`), whether the left dock
 * or the top-left pane owns the corner.
 */
export function MacTrafficLightInset({ owner }: { owner: DockControlOwner }) {
  const collapsed = useTabsStore((s) => s.docks.left?.collapsed ?? false);
  if (!isMacPlatform()) return null;
  const ownsEdge = owner === "dock" ? !collapsed : collapsed;
  if (!ownsEdge) return null;
  return (
    <div
      aria-hidden="true"
      className="basalt-no-drag-region h-full w-[calc(80px-var(--sat-chrome-ribbon-width))] shrink-0"
    />
  );
}
