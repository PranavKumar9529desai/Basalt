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
import { HeaderBandRule } from "@workspace/ui/components/header-band";
import { TabsBar } from "../features/tabs";
import type { PaneId } from "../features/tabs";
import { useTabsStore } from "../features/tabs";
import { isMacPlatform, isWindowsPlatform } from "./WindowControls";
import { isMarkdownPath } from "@workspace/ui";
import { prefetchNote } from "../features/editor";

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
  return (
    <div className="relative min-w-0 shrink-0">
      <TabsBar
        paneId={paneId as PaneId}
        onSelectTab={onSelectTab}
        onCloseTab={onCloseTab}
        onPinToggle={onPinToggle}
        onTabPointerDown={handleTabPointerDown}
        className={
          rightCollapsed ? (isWindowsPlatform() ? "pr-[174px]" : "pr-[40px]") : ""
        }
        leftSlot={
          isMacPlatform() && leftCollapsed ? (
            <div
              className="w-[34px] shrink-0"
              data-tauri-drag-region=""
              aria-hidden="true"
            />
          ) : null
        }
      />
      <HeaderBandRule className="absolute inset-x-0 bottom-0" />
    </div>
  );
}
