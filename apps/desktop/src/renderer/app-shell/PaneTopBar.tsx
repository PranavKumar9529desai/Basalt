/**
 * Per-pane top bar.
 *
 * Deliberately a component rather than a callback that closes over the dock
 * collapse state: `WorkspaceLayout` hands `renderView` to every memoized
 * `PaneRenderer`, so anything that callback closes over becomes a prop of every
 * pane. Closing over `leftCollapsed`/`rightCollapsed` meant toggling a dock
 * changed `renderView`'s identity and re-rendered the whole pane tree.
 *
 * Ownership: a tab group owns its tabs, its `+` and its overflow menu — nothing
 * else. Window chrome (dock toggles, caption gutter) belongs to the frame; it
 * used to be mounted here, which produced one dock toggle and one gutter per
 * pane. See `RightDockToggle` and `BandEdgeGaps`.
 */
import { useCallback } from "react";
import { IconLayoutColumns, IconLayoutRows } from "@tabler/icons-react";
import { commandService } from "@workspace/commands";
import { HeaderBandRule } from "@workspace/ui/components/header-band";
import { TabsBar } from "../features/tabs";
import type { PaneId } from "../features/tabs";
import { useTabsStore } from "../features/tabs";
import { isMarkdownPath } from "@workspace/ui";
import { prefetchNote } from "../features/editor";
import { useVaultUiStore } from "../shared";
import { BandLeadingGap, BandTrailingGap } from "./BandEdgeGaps";

export interface PaneTopBarProps {
  paneId: string;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onPinToggle: (tabId: string) => void;
  /** This pane is the leftmost cell of the band (`bandEdgePaneIds`). */
  isTopLeft?: boolean;
  /** This pane is the rightmost cell of the band (`bandEdgePaneIds`). */
  isTopRight?: boolean;
}

/** Pane-scoped split actions: menu items, not permanent chrome. */
const SPLIT_ACTIONS = [
  {
    id: "split-right",
    label: "Split right",
    icon: <IconLayoutColumns size={14} stroke={2} />,
    onSelect: () => commandService.execute("pane:split-right"),
  },
  {
    id: "split-down",
    label: "Split down",
    icon: <IconLayoutRows size={14} stroke={2} />,
    onSelect: () => commandService.execute("pane:split-down"),
  },
];

export function PaneTopBar({
  paneId,
  onSelectTab,
  onCloseTab,
  onPinToggle,
  isTopLeft = false,
  isTopRight = false,
}: PaneTopBarProps) {
  const handleTabPointerDown = useCallback((tabId: string) => {
    const tab = useTabsStore.getState().tabs[tabId];
    if (tab?.path && isMarkdownPath(tab.path)) {
      void prefetchNote(tab.path).catch(() => {});
    }
  }, []);

  const controller = useVaultUiStore((s) => s.controller);
  return (
    <div className="relative min-w-0 shrink-0">
      <TabsBar
        paneId={paneId as PaneId}
        onSelectTab={onSelectTab}
        onCloseTab={onCloseTab}
        onPinToggle={onPinToggle}
        onTabPointerDown={handleTabPointerDown}
        actions={SPLIT_ACTIONS}
        trailingGap={<BandTrailingGap enabled={isTopRight} />}
        onCreateTab={
          controller
            ? () => {
                void controller.createNoteInstant();
              }
            : undefined
        }
        leftSlot={<BandLeadingGap enabled={isTopLeft} />}
      />
      <HeaderBandRule className="absolute inset-x-0 bottom-0" />
    </div>
  );
}
