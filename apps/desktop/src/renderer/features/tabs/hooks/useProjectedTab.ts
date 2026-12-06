import { useMemo } from "react";
import { projectTabModel } from "../lib/tabRuntime";
import { useTabsStore } from "../store";
import type { TabId, TabWithRuntime } from "../types";

export function useProjectedTab(
  tabId: TabId | null | undefined,
): TabWithRuntime | null {
  const tab = useTabsStore((s) => (tabId ? s.tabs[tabId] : undefined));
  const runtime = useTabsStore((s) =>
    tabId ? s.tabRuntime[tabId] : undefined,
  );
  return useMemo(
    () => (tab ? projectTabModel(tab, runtime) : null),
    [tab, runtime],
  );
}
