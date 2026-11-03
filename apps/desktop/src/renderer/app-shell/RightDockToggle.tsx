import { IconLayoutSidebarRightCollapse, IconLayoutSidebarRightExpand } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { useTabsStore } from "../features/tabs";

/**
 * The window's right-dock toggle.
 *
 * Owned by the frame and mounted exactly once (`WorkspaceFrame.bandTrailing`),
 * because it drives a window-level state (`docks.right.collapsed`) and sits at
 * the window's trailing band edge. Mounting it per pane — as the tab strip
 * briefly did — produced one toggle per pane for a single dock.
 */
export function RightDockToggle() {
  const collapsed = useTabsStore((s) => s.docks.right?.collapsed ?? true);
  const dockSetCollapsed = useTabsStore((s) => s.dockSetCollapsed);

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="sat-ghost"
            size="icon-sm"
            aria-label={collapsed ? "Expand right dock" : "Collapse right dock"}
            aria-pressed={!collapsed}
            data-workspace-control="dock-right"
            onClick={() => dockSetCollapsed("right", !collapsed)}
            className="h-7 w-7 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
          />
        }
      >
        {collapsed ? (
          <IconLayoutSidebarRightExpand size={16} stroke={2} />
        ) : (
          <IconLayoutSidebarRightCollapse size={16} stroke={2} />
        )}
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <span>{collapsed ? "Expand right dock" : "Collapse right dock"}</span>
      </TooltipContent>
    </Tooltip>
  );
}
