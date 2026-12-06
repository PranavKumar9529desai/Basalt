/**
 * Per-pane top bar.
 *
 * Deliberately a component rather than a callback that closes over the dock
 * collapse state: `Workspace` hands `renderView` to every memoized
 * `PaneRenderer`, so anything that callback closes over becomes a prop of every
 * pane. Closing over dock state meant toggling a dock changed `renderView`'s
 * identity and re-rendered the whole pane tree. The header itself stays a pure
 * tab-group surface; the edge controls read their own state inside
 * edge control, so only the top-edge bar mounts one.
 */
import { Icon } from "@workspace/ui/components/icons";
import { useCallback } from "react";
import { commandService } from "@workspace/commands";
import { bandEdgePaneIds, TabStrip } from "../features/tabs";
import type { PaneId } from "../features/tabs";
import { useTabsStore } from "../features/tabs";
import { isMarkdownPath } from "@workspace/ui";
import { prefetchNote } from "../features/editor";
import {
  CaptionInset,
  LeftDockControl,
  MacTrafficLightInset,
  RightDockControl,
} from "./DockControl";

export interface PaneTopBarProps {
  paneId: string;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  isTopLeft?: boolean;
  isTopRight?: boolean;
}

/** Pane-scoped split actions: menu items, not permanent chrome. */
const SPLIT_ACTIONS = [
  {
    id: "split-right",
    label: "Split right",
    icon: <Icon name="layout-columns" size={14} stroke={2} />,
    onSelect: () => commandService.execute("pane:split-right"),
  },
  {
    id: "split-down",
    label: "Split down",
    icon: <Icon name="layout-rows" size={14} stroke={2} />,
    onSelect: () => commandService.execute("pane:split-down"),
  },
];

export function PaneTopBar({
  paneId,
  onSelectTab,
  onCloseTab,
  isTopLeft: propIsTopLeft,
  isTopRight: propIsTopRight,
}: PaneTopBarProps) {
  const storeIsTopLeft = useTabsStore(
    (s) => bandEdgePaneIds(s.root).left === paneId,
  );
  const storeIsTopRight = useTabsStore(
    (s) => bandEdgePaneIds(s.root).right === paneId,
  );
  const isTopLeft = propIsTopLeft ?? storeIsTopLeft;
  const isTopRight = propIsTopRight ?? storeIsTopRight;
  const handleTabPointerDown = useCallback((tabId: string) => {
    const tab = useTabsStore.getState().tabs[tabId];
    if (tab?.path && isMarkdownPath(tab.path)) {
      void prefetchNote(tab.path).catch(() => {});
    }
  }, []);

  return (
    <TabStrip
      paneId={paneId as PaneId}
      onSelectTab={onSelectTab}
      onCloseTab={onCloseTab}
      onTabPointerDown={handleTabPointerDown}
      actions={SPLIT_ACTIONS}
      leftSlot={
        isTopLeft ? (
          <>
            <MacTrafficLightInset owner="pane" />
            <LeftDockControl owner="pane" />
          </>
        ) : undefined
      }
      rightSlot={
        isTopRight ? (
          <>
            <RightDockControl owner="pane" />
            <CaptionInset owner="pane" />
          </>
        ) : undefined
      }
      onCreateTab={() => void commandService.execute("tabs:new")}
    />
  );
}
