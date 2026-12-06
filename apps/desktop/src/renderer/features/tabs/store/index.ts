import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import type { TabId, TabModel, TabRuntimeState, LayoutNode } from "../types";
import { createCoreSlice } from "./core";
import { createPersistenceSlice } from "./persistence";
import type { TabsState } from "./types";
import { createLeaf } from "../lib/layoutTree";
import {
  createEmptyTabModel,
  createEmptyTabRuntime,
} from "../lib/emptyTab";
import { newTabId } from "../lib/ids";

const initialTabId = newTabId();
const initialLeaf = createLeaf([initialTabId]);

const initial: Pick<
  TabsState,
  | "tabs"
  | "tabRuntime"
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
  tabRuntime: {
    [initialTabId]: createEmptyTabRuntime(),
  } as Record<TabId, TabRuntimeState>,
  root: initialLeaf as LayoutNode,
  activePaneId: initialLeaf.id,
  closedTabs: [],
  persistVersion: 0,
  dockPersistVersion: 0,
  docks: {},
};

export const useTabsStore = create<TabsState>()(
  subscribeWithSelector((set, get, api) => ({
    ...initial,
    ...createCoreSlice(set, get, api),
    ...createPersistenceSlice(set, get, api),
  })),
);

export type {  TabsState } from "./types";
