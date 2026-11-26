import { create } from "zustand";
import type { TabId, TabModel, LayoutNode } from "../types";
import { createCoreSlice } from "./core";
import { createPersistenceSlice } from "./persistence";
import type { TabsState } from "./types";
import { createLeaf } from "../lib/layoutTree";
import { createEmptyTabModel } from "../lib/emptyTab";
import { newTabId } from "../lib/ids";

const initialTabId = newTabId();
const initialLeaf = createLeaf([initialTabId]);

const initial: Pick<
  TabsState,
  | "tabs"
  | "root"
  | "activePaneId"
  | "closedTabs"
  | "persistVersion"
  | "dockPersistVersion"
  | "docks"
> = {
  tabs: {
    [initialTabId]: createEmptyTabModel(initialTabId),
  } as Record<TabId, TabModel>,
  root: initialLeaf as LayoutNode,
  activePaneId: initialLeaf.id,
  closedTabs: [],
  persistVersion: 0,
  dockPersistVersion: 0,
  docks: {},
};

export const useTabsStore = create<TabsState>()((set, get, api) => ({
  ...initial,
  ...createCoreSlice(set, get, api),
  ...createPersistenceSlice(set, get, api),
}));

export type {  TabsState } from "./types";
