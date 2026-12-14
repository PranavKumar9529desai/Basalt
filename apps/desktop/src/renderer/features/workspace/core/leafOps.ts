import { WorkspaceItem, WorkspaceParent, withSuppressedPruning } from "./WorkspaceItem";
import { WorkspaceLeaf } from "./WorkspaceLeaf";
import { WorkspaceSidedock } from "./WorkspaceSidedock";
import { WorkspaceSplit, type SplitDirection } from "./WorkspaceSplit";
import { WorkspaceTabs } from "./WorkspaceTabs";
import {
  restoreScrollOffsets,
  snapshotScrollOffsets,
  withScrollPreservation,
} from "./WorkspaceLeaf";
import { firstTabsIn, tabsOfLeaf, walkTree } from "./treeWalk";
import type { Workspace } from "./Workspace";

export interface GetLeafOptions {
  viewType?: string;
  state?: Record<string, unknown>;
  newTab?: boolean;
  split?: boolean;
  direction?: SplitDirection;
  leaf?: WorkspaceLeaf;
}

export type WorkspaceSide = "main" | "left" | "right";

export interface LeafOpsContext {
  workspace: Workspace;
  createId: (prefix: string) => string;
  bumpVersion: () => void;
  onActiveLeafChange: (leaf: WorkspaceLeaf | null) => void;
  onLeafMenu: (leaf: WorkspaceLeaf) => void;
  onTabGroupMenu: (tabs: WorkspaceTabs) => void;
  handleLayoutChange: () => void;
  withSuppressedLayoutChange: <T>(fn: () => T) => T;
}

export interface LeafOps {
  getLeaf(options: GetLeafOptions): WorkspaceLeaf;
  splitLeaf(leaf: WorkspaceLeaf, direction?: SplitDirection): WorkspaceLeaf;
  splitLeafAt(
    targetTabs: WorkspaceTabs,
    leaf: WorkspaceLeaf,
    direction: SplitDirection,
    before: boolean,
  ): WorkspaceTabs;
  moveLeaf(
    leaf: WorkspaceLeaf,
    targetTabs: WorkspaceTabs,
    index?: number,
  ): WorkspaceLeaf;
  moveLeafToSide(leaf: WorkspaceLeaf, side: WorkspaceSide): WorkspaceLeaf;
  handleKeydown(event: KeyboardEvent): void;
  bindTree(tree: WorkspaceItem): void;
  syncActiveLeafValidity(): void;
  notifyLeavesIfChanged(): void;
  syncLeafSubscriptions(): void;
  disposeSubscriptions(): void;
  resetMountedSignature(): void;
}

/**
 * Leaf lifecycle operations (allocation, split, move, focus keys) extracted
 * from the coordinator so `Workspace.ts` stays a thin shell. All state lives
 * on the workspace instance passed in the context.
 */
export function createLeafOps(ctx: LeafOpsContext): LeafOps {
  const ws = ctx.workspace;
  const subscriptions = new Map<string, { dispose(): void }>();
  let mountedSignature = "";

  function ensureRootTabs(): WorkspaceTabs {
    let tabs = firstTabsIn(ws.rootSplit);
    if (!tabs) {
      tabs = new WorkspaceTabs({ id: ctx.createId("pane") });
      ws.rootSplit.insertChild(tabs);
    }
    return tabs;
  }

  function findReusableLeaf(
    requestedType: string | undefined,
  ): WorkspaceLeaf | null {
    for (const candidate of [ws.activeLeaf, ws.mostRecentNavigationLeaf]) {
      if (!candidate || candidate.pinned) continue;
      if (!ws.isNavigationView(candidate.viewType)) continue;
      if (requestedType !== undefined && candidate.viewType !== requestedType) {
        continue;
      }
      return candidate;
    }
    return null;
  }

  function createLeafInActiveTabs(
    viewType: string,
    state?: Record<string, unknown>,
  ): WorkspaceLeaf {
    const activeTabs = ws.activeLeaf ? tabsOfLeaf(ws.activeLeaf) : null;
    const activeIsNavigation = ws.activeLeaf
      ? ws.isNavigationView(ws.activeLeaf.viewType)
      : false;
    let tabs: WorkspaceTabs | null = null;
    if (activeTabs && (!ws.isNavigationView(viewType) || activeIsNavigation)) {
      tabs = activeTabs;
    }
    if (!tabs && ws.mostRecentNavigationLeaf) {
      tabs = tabsOfLeaf(ws.mostRecentNavigationLeaf);
    }
    tabs ??= firstTabsIn(ws.rootSplit) ?? ensureRootTabs();
    const leaf = new WorkspaceLeaf({
      id: ctx.createId("leaf"),
      viewType,
      state: state ?? {},
      getIcon: (type) => ws.resolveViewIcon(type),
      getTitle: (type) => ws.resolveViewTitle(type),
    });
    tabs.insertChild(leaf);
    return leaf;
  }

  function splitLeafToNewLeaf(
    anchor: WorkspaceLeaf | null,
    viewType: string,
    state: Record<string, unknown> | undefined,
    direction: SplitDirection = "horizontal",
  ): WorkspaceLeaf {
    const newLeaf = new WorkspaceLeaf({
      id: ctx.createId("leaf"),
      viewType,
      state: state ?? {},
      getIcon: (type) => ws.resolveViewIcon(type),
      getTitle: (type) => ws.resolveViewTitle(type),
    });
    return withScrollPreservation(
      anchor?.containerEl ?? newLeaf.containerEl,
      () => {
        const anchorTabs = anchor ? tabsOfLeaf(anchor) : null;
        if (!anchorTabs || !anchorTabs.parent) {
          ensureRootTabs().insertChild(newLeaf);
          return newLeaf;
        }
        const newTabs = new WorkspaceTabs({ id: ctx.createId("pane") });
        newTabs.insertChild(newLeaf);
        const desired: SplitDirection = anchor?.isInSidedock()
          ? "vertical"
          : direction;
        const parent = anchorTabs.parent as unknown as WorkspaceParent;
        if (
          parent instanceof WorkspaceSplit &&
          !(parent instanceof WorkspaceSidedock) &&
          parent.direction === desired
        ) {
          if (anchorTabs.dimension !== null) {
            const half = anchorTabs.dimension / 2;
            anchorTabs.dimension = half;
            newTabs.dimension = half;
          }
          parent.insertChild(
            newTabs,
            parent.children.indexOf(anchorTabs) + 1,
          );
        } else if (parent instanceof WorkspaceParent) {
          const inheritedDimension = anchorTabs.dimension;
          anchorTabs.dimension = null;
          const wrap = new WorkspaceSplit({
            id: ctx.createId("split"),
            direction: desired,
            dimension: inheritedDimension,
          });
          parent.replaceChild(anchorTabs, wrap);
          wrap.insertChild(anchorTabs, 0);
          wrap.insertChild(newTabs, 1);
        } else {
          ensureRootTabs().insertChild(newLeaf);
        }
        return newLeaf;
      },
    );
  }

  function splitLeafAt(
    targetTabs: WorkspaceTabs,
    leaf: WorkspaceLeaf,
    direction: SplitDirection,
    before: boolean,
  ): WorkspaceTabs {
    const pane = new WorkspaceTabs({ id: ctx.createId("pane") });
    const sourceTabs = tabsOfLeaf(leaf);
    const scrollSnapshot = snapshotScrollOffsets(leaf.containerEl);
    ws.withSuppressedLayoutChange(() => {
      withSuppressedPruning(() => {
        if (sourceTabs) sourceTabs.removeChild(leaf, { notify: false });
        else leaf.detach();
        pane.insertChild(leaf);
      });
      const parent = targetTabs.parent;
      if (
        parent instanceof WorkspaceSplit &&
        !(parent instanceof WorkspaceSidedock) &&
        parent.direction === direction
      ) {
        if (targetTabs.dimension !== null) {
          const half = targetTabs.dimension / 2;
          targetTabs.dimension = half;
          pane.dimension = half;
        }
        const at = parent.children.indexOf(targetTabs);
        parent.insertChild(pane, before ? at : at + 1);
      } else if (parent instanceof WorkspaceParent) {
        const inheritedDimension = targetTabs.dimension;
        targetTabs.dimension = null;
        const wrap = new WorkspaceSplit({
          id: ctx.createId("split"),
          direction,
          dimension: inheritedDimension,
        });
        parent.replaceChild(targetTabs, wrap);
        if (before) {
          wrap.insertChild(pane, 0);
          wrap.insertChild(targetTabs, 1);
        } else {
          wrap.insertChild(targetTabs, 0);
          wrap.insertChild(pane, 1);
        }
      } else {
        ws.rootSplit.insertChild(pane);
      }
    });
    restoreScrollOffsets(leaf.containerEl, scrollSnapshot);
    sourceTabs?.pruneDegenerate();
    ws.setActiveLeaf(leaf, { focus: false });
    ctx.handleLayoutChange();
    return pane;
  }

  function syncLeafSubscriptions(): void {
    const leaves = ws.getAllLeaves();
    const ids = new Set(leaves.map((leaf) => leaf.id));
    for (const [id, sub] of Array.from(subscriptions)) {
      if (!ids.has(id)) {
        sub.dispose();
        subscriptions.delete(id);
      }
    }
    for (const leaf of leaves) {
      if (!subscriptions.has(leaf.id)) {
        subscriptions.set(
          leaf.id,
          leaf.onDidChange(() => ctx.bumpVersion()),
        );
      }
    }
  }

  const ops: LeafOps = {
    getLeaf(options: GetLeafOptions = {}): WorkspaceLeaf {
      const explicit = options.leaf;
      if (
        explicit &&
        !explicit.pinned &&
        (options.viewType === undefined ||
          explicit.viewType === options.viewType)
      ) {
        ws.revealLeaf(explicit);
        return explicit;
      }
      if (!options.newTab && !options.split) {
        const reusable = findReusableLeaf(options.viewType);
        if (reusable) {
          ws.setActiveLeaf(reusable);
          return reusable;
        }
      }
      const viewType = options.viewType ?? "markdown";
      const leaf = options.split
        ? splitLeafToNewLeaf(
            explicit ?? ws.activeLeaf ?? ws.mostRecentNavigationLeaf,
            viewType,
            options.state,
            options.direction,
          )
        : createLeafInActiveTabs(viewType, options.state);
      ws.setActiveLeaf(leaf);
      ctx.handleLayoutChange();
      return leaf;
    },

    splitLeaf(
      leaf: WorkspaceLeaf,
      direction: SplitDirection = "horizontal",
    ): WorkspaceLeaf {
      const created = splitLeafToNewLeaf(leaf, leaf.viewType, {}, direction);
      ws.setActiveLeaf(created);
      ctx.handleLayoutChange();
      return created;
    },

    splitLeafAt,

    moveLeaf(
      leaf: WorkspaceLeaf,
      targetTabs: WorkspaceTabs,
      index?: number,
    ): WorkspaceLeaf {
      const wasActive = ws.activeLeaf === leaf;
      const sourceTabs = tabsOfLeaf(leaf);
      if (sourceTabs === targetTabs) {
        targetTabs.moveChild(leaf, index);
        ctx.handleLayoutChange();
        return leaf;
      }
      withScrollPreservation(leaf.containerEl, () => {
        ctx.withSuppressedLayoutChange(() => {
          if (sourceTabs) sourceTabs.removeChild(leaf, { notify: false });
          else leaf.detach();
          targetTabs.insertChild(leaf, index);
        });
      });
      ctx.handleLayoutChange();
      ctx.bumpVersion();
      if (wasActive) ws.setActiveLeaf(leaf, { focus: false });
      return leaf;
    },

    moveLeafToSide(leaf: WorkspaceLeaf, side: WorkspaceSide): WorkspaceLeaf {
      const tree =
        side === "main"
          ? ws.rootSplit
          : side === "left"
            ? ws.leftSplit
            : ws.rightSplit;
      let tabs = firstTabsIn(tree);
      if (!tabs) {
        tabs = new WorkspaceTabs({ id: ctx.createId("pane") });
        tree.insertChild(tabs);
      }
      if (tree instanceof WorkspaceSidedock) tree.expand();
      return ops.moveLeaf(leaf, tabs);
    },

    handleKeydown(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.(".workspace-tab-overflow-menu")) return;
      if (
        target?.closest?.(
          "input, textarea, select, [contenteditable], [role=\"dialog\"]",
        )
      ) {
        return;
      }
      const active = ws.activeLeaf;
      if (
        active &&
        !ws.isNavigationView(active.viewType) &&
        ws.mostRecentNavigationLeaf &&
        ws.mostRecentNavigationLeaf !== active
      ) {
        event.preventDefault();
        ws.setActiveLeaf(ws.mostRecentNavigationLeaf);
      }
    },

    bindTree(tree: WorkspaceItem): void {
      tree.layoutChangeListener = () => ctx.handleLayoutChange();
      walkTree(tree, (item) => {
        if (item instanceof WorkspaceLeaf) {
          item.onCloseRequest = (leaf) => {
            ws.closeActiveOrUnpin(leaf);
          };
          item.setViewResolvers(
            (viewType) => ws.resolveViewIcon(viewType),
            (viewType) => ws.resolveViewTitle(viewType),
          );
        }
        if (item instanceof WorkspaceSidedock) {
          item.onDockStateChange = () => ctx.bumpVersion();
        }
        if (item instanceof WorkspaceTabs) {
          item.refreshHeader();
          item.onCurrentTabChange = (tabs) => {
            const leaf = tabs.getActiveLeaf();
            if (leaf) ws.setActiveLeaf(leaf, { focus: false });
          };
          item.onLeafCloseRequest = (leaf) => {
            ws.closeActiveOrUnpin(leaf);
          };
          item.onLeafMenu = (leaf) => ctx.onLeafMenu(leaf);
          item.onTabGroupMenu = (tabs) => ctx.onTabGroupMenu(tabs);
          item.onPaneAction = (action, tabs) => {
            if (action === "new-tab") {
              const created = new WorkspaceLeaf({
                id: ctx.createId("leaf"),
                viewType: "empty",
                state: {},
                getIcon: (type) => ws.resolveViewIcon(type),
                getTitle: (type) => ws.resolveViewTitle(type),
              });
              tabs.insertChild(created);
              ws.setActiveLeaf(created);
              return;
            }
            const active = tabs.getActiveLeaf();
            if (action === "toggle-stacked") {
              tabs.setStacked(!tabs.stacked);
              return;
            }
            if (action === "close-all-tabs") {
              for (const leaf of tabs.leaves.filter(
                (candidate) => !candidate.pinned,
              )) {
                ws.closeLeaf(leaf);
              }
              return;
            }
            if (!active) return;
            const created = splitLeafToNewLeaf(
              active,
              "empty",
              {},
              action === "split-down" ? "vertical" : "horizontal",
            );
            ws.setActiveLeaf(created);
            ctx.handleLayoutChange();
          };
        }
      });
    },

    syncActiveLeafValidity(): void {
      const previousActive = ws.activeLeaf;
      if (ws.activeLeaf && ws.getLeafById(ws.activeLeaf.id) !== ws.activeLeaf) {
        ws.activeLeaf = null;
      }
      const recent = ws.mostRecentNavigationLeaf;
      if (recent && ws.getLeafById(recent.id) !== recent) {
        ws.mostRecentNavigationLeaf = null;
      }
      if (!ws.activeLeaf) {
        const fallback =
          ws.mostRecentNavigationLeaf ??
          firstTabsIn(ws.rootSplit)?.getActiveLeaf() ??
          ws.getAllLeaves()[0] ??
          null;
        if (fallback) {
          ws.activeLeaf = fallback;
          if (ws.isNavigationView(fallback.viewType)) {
            ws.mostRecentNavigationLeaf = fallback;
          }
          if (fallback !== previousActive) {
            ctx.onActiveLeafChange(fallback);
          }
        }
      } else if (
        !ws.mostRecentNavigationLeaf &&
        ws.isNavigationView(ws.activeLeaf.viewType)
      ) {
        ws.mostRecentNavigationLeaf = ws.activeLeaf;
      }
    },

    notifyLeavesIfChanged(): void {
      const signature = ws
        .getMountedLeaves()
        .map((leaf) => `${leaf.id}:${leaf.viewType}`)
        .join(",");
      if (signature === mountedSignature) return;
      mountedSignature = signature;
      syncLeafSubscriptions();
      ctx.bumpVersion();
    },

    syncLeafSubscriptions,
    disposeSubscriptions(): void {
      for (const sub of subscriptions.values()) sub.dispose();
      subscriptions.clear();
    },
    resetMountedSignature(): void {
      mountedSignature = "";
    },
  };
  return ops;
}
