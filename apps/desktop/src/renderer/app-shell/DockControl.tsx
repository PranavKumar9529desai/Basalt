import { Toggle } from "@workspace/ui/components/ui/toggle";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { useTabsStore } from "../features/tabs";
import { isMacPlatform } from "./WindowControls";

export type DockControlOwner = "pane" | "dock";

/**
 * The right-dock toggle host follows Obsidian's `updateFrameless` branch:
 * Linux/Windows hidden titles keep it in the top-right pane header in both
 * states; macOS moves it into the dock header while the dock is open.
 */
export function RightDockControl({ owner }: { owner: DockControlOwner }) {
  const collapsed = useTabsStore((s) => s.docks.right?.collapsed ?? true);
  const inPane = collapsed || !isMacPlatform();
  const inDock = !collapsed && isMacPlatform();
  if (owner === "dock" ? !inDock : !inPane) return null;
  return <DockToggle side="right" collapsed={collapsed} className="w-[34px]" />;
}

/**
 * macOS overhangs the 48px ribbon with its traffic lights, so the left toggle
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
  // The name stays constant; pressed state is surfaced by aria-pressed.
  const label = `Toggle ${side} dock`;
  const hint = collapsed ? `Expand ${side} dock` : `Collapse ${side} dock`;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Toggle
            size="icon-sm"
            aria-label={label}
            pressed={!collapsed}
            data-workspace-control={`dock-${side}`}
            onPressedChange={(pressed) => dockSetCollapsed(side, !pressed)}
            className={`basalt-no-drag-region h-7 self-center text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] ${className}`}
          />
        }
      >
        <DockToggleIcon side={side} expanded={!collapsed} />
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <span>{hint}</span>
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
 * Space for the frameless caption buttons, owned by the header on the window's
 * trailing edge: the right dock header while it is open, the top-right pane
 * while it is closed. macOS draws traffic lights on the left.
 */
export function CaptionInset({ owner }: { owner: DockControlOwner }) {
  const collapsed = useTabsStore((s) => s.docks.right?.collapsed ?? true);
  if (isMacPlatform()) return null;
  const ownsEdge = owner === "dock" ? !collapsed : collapsed;
  if (!ownsEdge) return null;
  return (
    <div
      aria-hidden="true"
      data-caption-inset=""
      className="basalt-drag-region h-full w-[var(--sat-chrome-caption-gutter)] shrink-0"
    />
  );
}

/**
 * macOS traffic lights overhang the 48px ribbon by 32px. The top-left header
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
