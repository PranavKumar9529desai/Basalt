import type {
  TabId,
  TabModel,
  TabRuntimeState,
  TabWithRuntime,
} from "../types";

export const DEFAULT_TAB_RUNTIME: TabRuntimeState = {
  isDirty: false,
  lastAccessedAt: 0,
  docEpoch: 0,
};

export function pruneTabRuntime(
  tabRuntime: Record<TabId, TabRuntimeState>,
  tabs: Record<TabId, TabModel>,
): Record<TabId, TabRuntimeState> {
  const next: Record<TabId, TabRuntimeState> = {};
  for (const id of Object.keys(tabs)) {
    if (tabRuntime[id]) next[id] = tabRuntime[id];
  }
  return next;
}

export function projectTabModel(
  tab: TabModel,
  runtime?: TabRuntimeState,
): TabWithRuntime {
  return {
    ...DEFAULT_TAB_RUNTIME,
    ...runtime,
    ...tab,
  };
}

export function projectTab(
  state: {
    tabs: Record<TabId, TabModel>;
    tabRuntime: Record<TabId, TabRuntimeState>;
  },
  tabId: TabId | null | undefined,
): TabWithRuntime | null {
  if (!tabId) return null;
  const tab = state.tabs[tabId];
  if (!tab) return null;
  return projectTabModel(tab, state.tabRuntime[tabId]);
}
