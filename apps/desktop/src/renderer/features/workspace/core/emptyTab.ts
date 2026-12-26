import type { Workspace } from "./Workspace";
import type { WorkspaceLeaf } from "./WorkspaceLeaf";
import { collectLeaves, firstTabsIn } from "./workspaceLayout";

const EMPTY_TAB_STATE = Object.freeze({ path: "view://empty", title: "New tab" });

/** Durable state for the placeholder "New tab" leaf. */
export function emptyLeafState(
  state?: Record<string, unknown>,
): Record<string, unknown> {
  return { ...EMPTY_TAB_STATE, ...state };
}

/** Give a zero-leaf main tree the durable "New tab" placeholder leaf. */
export function ensureMainPaneOccupied(
  ws: Workspace,
): WorkspaceLeaf | null {
  if (ws.rootSplit.children.length === 0) {
    ws.withSuppressedLayoutChange(() => ws.rootSplit.insertChild(ws.createTabs()));
  }
  if (collectLeaves(ws.rootSplit).length > 0) return null;
  const tabs = firstTabsIn(ws.rootSplit);
  if (!tabs) return null;
  ws.bindItem(tabs);
  const leaf = ws.createLeaf("empty");
  ws.withSuppressedLayoutChange(() => tabs.insertChild(leaf));
  return leaf;
}
