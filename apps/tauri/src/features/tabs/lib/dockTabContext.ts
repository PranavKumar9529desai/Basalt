/**
 * DockTabContext — per-tab context for dock views (ADR-051 §3).
 *
 * Views rendered inside a dock group need to know their own dock tab
 * (pinned state, id) to honor behaviors like selection freeze. The
 * provider is mounted in app-shell SideDock; consumers are view
 * components (features or app-shell views), which may import this from
 * features/tabs only.
 */
import { createContext, useContext } from "react";
import type { ViewSide } from "@workspace/views";
import type { DockGroupId, DockTabId } from "../types";

export interface DockTabContextValue {
  side: ViewSide;
  groupId: DockGroupId;
  tabId: DockTabId;
  viewType: string;
  pinned: boolean;
  setPinned: (pinned: boolean) => void;
}

const DockTabContext = createContext<DockTabContextValue | null>(null);

/** Mounted by SideDock around each docked view instance. */
export const DockTabContextProvider = DockTabContext.Provider;

/** Dock view hook — null when the component renders outside a dock tab. */
export function useDockTabContext(): DockTabContextValue | null {
  return useContext(DockTabContext);
}
