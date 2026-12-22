import type { Workspace } from "../features/workspace";
import type { App } from "../shared/app";

/** Structural tab/runtime notifications over hub topics plus leaf state. */
export function subscribeTabStructure(
  workspace: Workspace,
  events: App["events"],
  cb: () => void,
): () => void {
  const leafSubs = new Map<string, { dispose(): void }>();
  const syncLeafSubs = () => {
    const leaves = workspace.getAllLeaves();
    const ids = new Set(leaves.map((leaf) => leaf.id));
    for (const [id, subscription] of Array.from(leafSubs)) {
      if (ids.has(id)) continue;
      subscription.dispose();
      leafSubs.delete(id);
    }
    for (const leaf of leaves) {
      if (!leafSubs.has(leaf.id)) {
        leafSubs.set(leaf.id, leaf.onDidChangeState(() => cb()));
      }
    }
  };
  syncLeafSubs();
  const offTabs = events.on("workspace:tabs-changed", () => cb());
  const offLeaves = events.on("workspace:leaves-changed", () => {
    syncLeafSubs();
    cb();
  });
  return () => {
    offTabs();
    offLeaves();
    for (const subscription of leafSubs.values()) subscription.dispose();
    leafSubs.clear();
  };
}
