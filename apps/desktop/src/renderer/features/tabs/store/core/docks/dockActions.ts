import { viewRegistry } from "@workspace/views";
import type { DocksSlice, GetState, SetState } from "./types";
import { bump } from "./sanitize";

/** Dock shell state (collapse/width) and cross-dock open-in-pane. */
export function createDockActions(
  set: SetState,
  get: GetState,
): Pick<DocksSlice, "dockSetCollapsed" | "dockSetWidth" | "dockOpenInPane"> {
  return {
    dockSetCollapsed: (side, collapsed) => {
      set((state) => {
        const dock = state.docks[side];
        if (!dock || dock.collapsed === collapsed) return state;
        return bump({
          docks: {
            ...state.docks,
            [side]: { ...dock, collapsed },
          },
          dockPersistVersion: state.dockPersistVersion,
        });
      });
    },

    dockSetWidth: (side, width) => {
      set((state) => {
        const dock = state.docks[side];
        if (!dock || dock.width === width) return state;
        return bump({
          docks: {
            ...state.docks,
            [side]: { ...dock, width },
          },
          dockPersistVersion: state.dockPersistVersion,
        });
      });
    },

    dockOpenInPane: (tabId) => {
      const state = get();
      for (const side of ["left", "right"] as const) {
        const tab = state.docks[side]?.tabs[tabId];
        if (!tab) continue;
        const view = viewRegistry.get(tab.viewType);
        if (!view || view.placement === "dock") return;
        state.openView(tab.viewType, { title: view.name, activate: true });
        return;
      }
    },
  };
}
