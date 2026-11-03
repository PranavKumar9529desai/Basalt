/**
 * Per-pane top bar.
 *
 * Deliberately a component rather than a callback that closes over the dock
 * collapse state: `WorkspaceLayout` hands `renderView` to every memoized
 * `PaneRenderer`, so anything that callback closes over becomes a prop of every
 * pane. Closing over `leftCollapsed`/`rightCollapsed` meant toggling a dock
 * changed `renderView`'s identity and re-rendered the whole pane tree.
 *
 * Subscribing here keeps that state local to the one bar that needs it.
 */
import { useCallback, type DragEvent } from "react";
import { IconLayoutColumns, IconLayoutSidebarRightCollapse, IconLayoutSidebarRightExpand } from "@tabler/icons-react";
import { commandService } from "@workspace/commands";
import { Button } from "@workspace/ui/components/ui/button";
import { HeaderBandRule } from "@workspace/ui/components/header-band";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { TabsBar } from "../features/tabs";
import type { PaneId } from "../features/tabs";
import { useTabsStore } from "../features/tabs";
import { isMacPlatform, isLinuxPlatform, isWindowsPlatform, CAPTION_GUTTER_CLASS } from "./WindowControls";
import { isMarkdownPath } from "@workspace/ui";
import { prefetchNote } from "../features/editor";
import { useVaultUiStore } from "../shared";

export interface PaneTopBarProps {
  paneId: string;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onPinToggle: (tabId: string) => void;
  /** Set by callers that render the bar through `TabsBar`'s own drag wiring. */
  onTabDragStart?: (tabId: string, event: DragEvent<HTMLElement>) => void;
}

export function PaneTopBar({
  paneId,
  onSelectTab,
  onCloseTab,
  onPinToggle,
}: PaneTopBarProps) {
  const leftCollapsed = useTabsStore((s) => s.docks.left?.collapsed ?? false);
  const rightCollapsed = useTabsStore((s) => s.docks.right?.collapsed ?? true);

  const handleTabPointerDown = useCallback((tabId: string) => {
    const tab = useTabsStore.getState().tabs[tabId];
    if (tab?.path && isMarkdownPath(tab.path)) {
      void prefetchNote(tab.path).catch(() => {});
    }
  }, []);
  /** Caption gutter only; strip controls live inside the bar. */
  const reservedRight =
    isWindowsPlatform() || isLinuxPlatform() ? CAPTION_GUTTER_CLASS : "pr-[40px]";
  const controller = useVaultUiStore((s) => s.controller);
  const dockSetCollapsed = useTabsStore((s) => s.dockSetCollapsed);
  return (
    <div className="relative min-w-0 shrink-0">
      <TabsBar
        paneId={paneId as PaneId}
        onSelectTab={onSelectTab}
        onCloseTab={onCloseTab}
        onPinToggle={onPinToggle}
        onTabPointerDown={handleTabPointerDown}
        className={rightCollapsed ? reservedRight : ""}
        onCreateTab={
          controller
            ? () => {
                void controller.createNoteInstant();
              }
            : undefined
        }
        rightSlot={
          <>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="sat-ghost"
                    size="icon-sm"
                    aria-label="Split right"
                    onClick={() => commandService.execute("pane:split-right")}
                    className="h-7 w-7 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
                  >
                    <IconLayoutColumns size={16} stroke={2} />
                  </Button>
                }
              />
              <TooltipContent side="bottom">
                <span>Split right</span>
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="sat-ghost"
                    size="icon-sm"
                    aria-label="Toggle right dock"
                    aria-pressed={!rightCollapsed}
                    onClick={() =>
                      dockSetCollapsed("right", !rightCollapsed)
                    }
                    className="h-7 w-7 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
                  >
                    {rightCollapsed ? (
                      <IconLayoutSidebarRightExpand size={16} stroke={2} />
                    ) : (
                      <IconLayoutSidebarRightCollapse size={16} stroke={2} />
                    )}
                  </Button>
                }
              />
              <TooltipContent side="bottom">
                <span>
                  {rightCollapsed ? "Expand right dock" : "Collapse right dock"}
                </span>
              </TooltipContent>
            </Tooltip>
          </>
        }
        leftSlot={
          isMacPlatform() && leftCollapsed ? (
            <div
              className="basalt-drag-region w-[34px] shrink-0"
              aria-hidden="true"
            />
          ) : null
        }
      />
      <HeaderBandRule className="absolute inset-x-0 bottom-0" />
    </div>
  );
}
