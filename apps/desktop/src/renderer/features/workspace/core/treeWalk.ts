import { WorkspaceItem } from "./WorkspaceItem";
import { WorkspaceLeaf } from "./WorkspaceLeaf";
import { WorkspaceParent } from "./WorkspaceParent";
import { WorkspaceSidedock } from "./WorkspaceSidedock";
import { WorkspaceSplit } from "./WorkspaceSplit";
import { WorkspaceTabs } from "./WorkspaceTabs";

export function walkTree(
  item: WorkspaceItem,
  visit: (item: WorkspaceItem) => void,
): void {
  visit(item);
  if (item instanceof WorkspaceParent) {
    for (const child of item.children.slice()) walkTree(child, visit);
  }
}

/** Dispose every disposable node in a tree (tabs, splits, docks, leaves). */
export function disposeTree(item: WorkspaceItem): void {
  walkTree(item, (node) => {
    if (node instanceof WorkspaceTabs) node.dispose();
    if (node instanceof WorkspaceSidedock) node.dispose();
    else if (node instanceof WorkspaceSplit) node.dispose();
    if (node instanceof WorkspaceLeaf) node.dispose();
  });
}

export function tabsOfLeaf(leaf: WorkspaceLeaf): WorkspaceTabs | null {
  return leaf.parent instanceof WorkspaceTabs ? leaf.parent : null;
}

export function sidedockOfLeaf(leaf: WorkspaceLeaf): WorkspaceSidedock | null {
  let current: WorkspaceItem | null =
    (leaf.parent as unknown as WorkspaceItem | null) ?? null;
  while (current) {
    if (current instanceof WorkspaceSidedock) return current;
    current = (current.parent as unknown as WorkspaceItem | null) ?? null;
  }
  return null;
}

export function firstTabsIn(tree: WorkspaceItem): WorkspaceTabs | null {
  let found: WorkspaceTabs | null = null;
  walkTree(tree, (item) => {
    if (!found && item instanceof WorkspaceTabs) found = item;
  });
  return found;
}

export function collectLeaves(tree: WorkspaceItem): WorkspaceLeaf[] {
  const leaves: WorkspaceLeaf[] = [];
  walkTree(tree, (item) => {
    if (item instanceof WorkspaceLeaf) leaves.push(item);
  });
  return leaves;
}

/** Resolve the leaf a DOM event originated in, via `data-leaf-id` holders. */
export function leafFromEvent(
  event: Event,
  byId: (id: string) => WorkspaceLeaf | null,
): WorkspaceLeaf | null {
  const target = event.target as HTMLElement | null;
  const holder = target?.closest?.("[data-leaf-id]") as HTMLElement | null;
  const id = holder?.dataset.leafId;
  return id ? byId(id) : null;
}

/** Find the pane occupying the top-right corner of a split subtree. */
export function topRightTabsIn(item: WorkspaceItem): WorkspaceTabs | null {
  let cur: WorkspaceItem | undefined = item;
  while (cur) {
    if (cur instanceof WorkspaceTabs) return cur;
    if (cur instanceof WorkspaceParent && cur.children.length > 0) {
      const next: WorkspaceItem | undefined =
        cur instanceof WorkspaceSplit && cur.direction === "horizontal"
          ? cur.children[cur.children.length - 1]
          : cur.children[0];
      cur = next;
      continue;
    }
    return null;
  }
  return null;
}
