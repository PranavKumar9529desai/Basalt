import type { StateCreator } from "zustand";
import type { TabsState } from "../types";
import { computeLayoutPreset, type LayoutPresetId } from "../../lib/presets";

export interface PresetsSlice {
  applyLayoutPreset: (presetId: LayoutPresetId) => void;
}

export const createPresetsSlice: StateCreator<
  TabsState,
  [],
  [],
  PresetsSlice
> = (set, get) => ({
  applyLayoutPreset: (presetId: LayoutPresetId) => {
    const { root, activePaneId, tabs, docks } = get();
    const result = computeLayoutPreset({
      presetId,
      root,
      activePaneId,
      tabs,
      docks,
    });

    set((state) => ({
      root: result.root,
      activePaneId: result.activePaneId,
      docks: {
        ...state.docks,
        ...(result.docks.left ? { left: result.docks.left } : {}),
        ...(result.docks.right ? { right: result.docks.right } : {}),
      },
      tabs: result.newTabs ? { ...state.tabs, ...result.newTabs } : state.tabs,
      tabRuntime: result.newTabRuntime
        ? { ...state.tabRuntime, ...result.newTabRuntime }
        : state.tabRuntime,
      persistVersion: state.persistVersion + 1,
    }));
  },
});
