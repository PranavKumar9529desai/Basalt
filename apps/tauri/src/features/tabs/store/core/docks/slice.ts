import type { StateCreator } from "zustand";
import type { TabsState } from "../../types";
import type { DocksSlice } from "./types";
import { createGroupActions } from "./groupActions";
import { createTabActions } from "./tabActions";
import { createDockActions } from "./dockActions";

export const createDocksSlice: StateCreator<
  TabsState,
  [],
  [],
  DocksSlice
> = (set, get) => ({
  ...createGroupActions(set),
  ...createTabActions(set),
  ...createDockActions(set, get),
});