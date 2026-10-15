/**
 * DockTab — stable keep-alive host for a dock view. DockGroup itself observes
 * the whole dock slice, but an unchanged tab should not receive a fresh
 * context object (or rerender its potentially expensive view) on every
 * sibling update.
 */
import { memo, Suspense, useCallback, useMemo, type ComponentType } from "react";
import type { ViewDescriptor, ViewSide } from "@workspace/views";
import { DockTabContextProvider } from "../features/tabs";
import type { DockTabState } from "../features/tabs";

interface DockTabProps {
  side: ViewSide;
  groupId: string;
  tab: DockTabState;
  active: boolean;
  Content: ViewDescriptor["component"];
  dockSetPinned: (side: ViewSide, tabId: string, pinned: boolean) => void;
}

export const DockTab = memo(function DockTab({
  side,
  groupId,
  tab,
  active,
  Content,
  dockSetPinned,
}: DockTabProps) {
  const setPinned = useCallback(
    (pinned: boolean) => dockSetPinned(side, tab.id, pinned),
    [dockSetPinned, side, tab.id],
  );
  const contextValue = useMemo(
    () => ({
      side,
      groupId,
      tabId: tab.id,
      viewType: tab.viewType,
      pinned: tab.pinned ?? false,
      setPinned,
    }),
    [side, groupId, tab.id, tab.viewType, tab.pinned, setPinned],
  );

  const DockComponent = Content as ComponentType<Record<string, never>>;

  return (
    <DockTabContextProvider value={contextValue}>
      <div
        aria-hidden={active ? undefined : "true"}
        className={active ? "min-h-0 flex-1 overflow-y-auto" : "hidden"}
      >
        <Suspense fallback={null}>
          <DockComponent />
        </Suspense>
      </div>
    </DockTabContextProvider>
  );
});
