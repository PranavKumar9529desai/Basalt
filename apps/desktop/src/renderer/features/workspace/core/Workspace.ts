import { DisposableStore, RunOnceScheduler } from "@workspace/utils";
import {
  createDockToggleControl,
  isMacPlatformAttr,
  type DockToggleControl,
} from "./WorkspaceRibbon";
import {
  WorkspaceParent,
  createDomElement,
  createWorkspaceId,
} from "./WorkspaceItem";
import { WorkspaceLeaf } from "./WorkspaceLeaf";
import { WorkspaceRibbon } from "./WorkspaceRibbon";
import { WorkspaceSidedock } from "./WorkspaceSidedock";
import { WorkspaceRoot, type SplitDirection } from "./WorkspaceSplit";
import { WorkspaceTabs } from "./WorkspaceTabs";
import { buildRoot, buildSidedock, defaultHydrateContext } from "./hydrateTree";
import { createLeafOps, type GetLeafOptions, type LeafOps, type WorkspaceSide } from "./leafOps";
import { collectLeaves, disposeTree, firstTabsIn, leafFromEvent, sidedockOfLeaf, tabsOfLeaf, topRightTabsIn, walkTree } from "./treeWalk";
import {
  WORKSPACE_SNAPSHOT_VERSION,
  type WorkspaceSnapshotV4,
  type WorkspaceVaultTree,
} from "../persistence/schema";

export type { GetLeafOptions, WorkspaceSide };

export interface WorkspaceViewsLike {
  isNavigation(type: string): boolean | undefined;
  get?(type: string): { title?: string; name?: string } | undefined;
  getIcon?(type: string): string | undefined;
  getTitle?(type: string): string | undefined;
}

/** Structural subset of `WorkspacePersistenceController` (caller-owned). */
export interface WorkspacePersistenceLike {
  schedule(): void;
  markLayoutReady(): void;
  flush?(): Promise<unknown>;
}

export interface WorkspaceOptions {
  views?: WorkspaceViewsLike;
  persistence?: WorkspacePersistenceLike;
  saveLayout?: (snapshot: WorkspaceSnapshotV4) => void | Promise<void>;
  createId?: (prefix: string) => string;
  onLayoutChangeEvents?: () => void;
  onActiveLeafChange?: (leaf: WorkspaceLeaf | null) => void;
  onLeafMenu?: (leaf: WorkspaceLeaf) => void;
  onTabGroupMenu?: (tabs: WorkspaceTabs) => void;
}

const DEFAULT_NON_NAVIGATION_TYPES: ReadonlySet<string> = new Set([
  "file-explorer", "backlinks", "outgoing-links", "outline", "daily-calendar",
  "tags", "tag-wrangler", "bookmarks", "search", "explorer",
]);

/** Coordinator for the imperative workspace tree: splits, sidedocks, ribbon,
 * coalesced layout work, and focus routing. */
export class Workspace {
  readonly containerEl: HTMLElement;
  rootSplit: WorkspaceRoot;
  leftSplit: WorkspaceSidedock;
  rightSplit: WorkspaceSidedock;
  readonly leftRibbon: WorkspaceRibbon;
  readonly rightDockToggleEl: HTMLButtonElement;
  activeLeaf: WorkspaceLeaf | null = null;
  mostRecentNavigationLeaf: WorkspaceLeaf | null = null;
  vaultTree: WorkspaceVaultTree | undefined;

  private readonly views: WorkspaceViewsLike | undefined;
  private readonly persistence: WorkspacePersistenceLike | undefined;
  private readonly saveLayoutFn: WorkspaceOptions["saveLayout"];
  private readonly createId: (prefix: string) => string;
  private readonly onActiveLeafChange: WorkspaceOptions["onActiveLeafChange"];
  private readonly onLayoutChangeEvents: WorkspaceOptions["onLayoutChangeEvents"];
  private readonly store = new DisposableStore();
  private readonly leafOps: LeafOps;
  private readonly listeners = new Set<() => void>();
  private readonly layoutChangeScheduler = new RunOnceScheduler(() => this.onLayoutChangeEvents?.(), 10);
  private readonly saveScheduler = new RunOnceScheduler(() => void this.saveLayoutFn?.(this.serialize()), 1000);
  private ready = false;
  private readyCallbacks = new Set<() => void>();
  private disposed = false;
  private suppressSave = false;
  private suppressLayoutEvents = false;
  private readonly rightDockToggle: DockToggleControl;
  private rightToggleOwner: WorkspaceTabs | null = null;
  private captionInsetOwnerEl: HTMLElement | null = null;
  private updateQueued = false;
  private changeVersion = 0;
  private mountedLeavesVersion = 0;
  private mountedLeafIds = "";

  constructor(options: WorkspaceOptions = {}) {
    this.views = options.views;
    this.persistence = options.persistence;
    this.saveLayoutFn = options.saveLayout;
    this.createId = options.createId ?? ((prefix) => createWorkspaceId(prefix));
    this.onActiveLeafChange = options.onActiveLeafChange;
    this.onLayoutChangeEvents = options.onLayoutChangeEvents;
    this.leafOps = createLeafOps({
      workspace: this,
      onLeafMenu: (leaf) => options.onLeafMenu?.(leaf),
      onTabGroupMenu: (tabs) => options.onTabGroupMenu?.(tabs),
      createId: (prefix) => this.createId(prefix),
      bumpVersion: () => this.bumpVersion(),
      onActiveLeafChange: (leaf) => this.onActiveLeafChange?.(leaf),
      handleLayoutChange: () => this.handleLayoutChange(),
      withSuppressedLayoutChange: (fn) => this.withSuppressedLayoutChange(fn),
    });

    this.containerEl = createDomElement("div", "workspace-layout");
    this.leftRibbon = new WorkspaceRibbon();
    this.leftRibbon.onToggleLeftDock = () => this.leftSplit.toggle();
    this.rightDockToggle = createDockToggleControl({
      side: "right",
      className: "workspace-dock-toggle mod-right basalt-no-drag-region sat-type-label",
      initialExpanded: false,
      store: this.store,
      onClick: () => this.rightSplit.toggle(),
    });
    this.rightDockToggleEl = this.rightDockToggle.el;

    this.rootSplit = new WorkspaceRoot(this.createId("root"));
    this.rootSplit.insertChild(new WorkspaceTabs({ id: this.createId("pane") }));
    this.leftSplit = new WorkspaceSidedock({ id: this.createId("sidedock-left"), side: "left", collapsed: false });
    this.rightSplit = new WorkspaceSidedock({ id: this.createId("sidedock-right"), side: "right", collapsed: true });
    this.layoutShellDom();
    this.leafOps.bindTree(this.rootSplit);
    this.leafOps.bindTree(this.leftSplit);
    this.leafOps.bindTree(this.rightSplit);
    this.store.add(this.layoutChangeScheduler);
    this.store.add(this.saveScheduler);
    this.store.addEventListener(this.containerEl, "keydown", (event) =>
      this.leafOps.handleKeydown(event as KeyboardEvent),
    );
    this.store.addEventListener(this.containerEl, "focusin", (event) => {
      const leaf = leafFromEvent(event, (id) => this.getLeafById(id));
      if (leaf && leaf !== this.activeLeaf) this.setActiveLeaf(leaf, { focus: false });
    });
  }

  get layoutReady(): boolean {
    return this.ready;
  }

  getChangeVersion(): number {
    return this.changeVersion;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  attachTo(host: HTMLElement): void {
    host.append(this.containerEl);
    this.requestUpdateLayout();
  }

  onLayoutReady(callback: () => void): () => void {
    if (this.ready) {
      callback();
      return () => {};
    }
    this.readyCallbacks.add(callback);
    return () => { this.readyCallbacks.delete(callback); };
  }

  markLayoutReady(): void {
    if (this.ready || this.disposed) return;
    this.ready = true;
    this.persistence?.markLayoutReady();
    const callbacks = Array.from(this.readyCallbacks);
    this.readyCallbacks.clear();
    for (const callback of callbacks) callback();
  }

  requestUpdateLayout(): void {
    if (this.updateQueued || this.disposed) return;
    this.updateQueued = true;
    queueMicrotask(() => {
      this.updateQueued = false;
      if (this.disposed) return;
      for (const tree of this.trees()) {
        walkTree(tree, (item) => {
          if (item instanceof WorkspaceParent) item.recomputeChildrenDimensions();
        });
      }
      this.refreshDockControls();
    });
  }

  requestLayoutChangeEvents(): void {
    if (!this.disposed) this.layoutChangeScheduler.schedule();
  }
  requestSaveLayout(): void {
    if (this.disposed || this.suppressSave) return;
    if (this.persistence) return void this.persistence.schedule();
    if (this.saveLayoutFn) this.saveScheduler.schedule();
  }

  async flushSaveLayout(): Promise<void> {
    if (this.persistence?.flush) return void (await this.persistence.flush());
    this.saveScheduler.cancel();
    await this.saveLayoutFn?.(this.serialize());
  }

  isNavigationView(viewType: string): boolean {
    const resolved = this.views?.isNavigation(viewType);
    if (typeof resolved === "boolean") return resolved;
    return !DEFAULT_NON_NAVIGATION_TYPES.has(viewType);
  }

  resolveViewIcon(viewType: string): string | undefined {
    return this.views?.getIcon?.(viewType);
  }

  resolveViewTitle(viewType: string): string | undefined {
    return this.views?.getTitle?.(viewType);
  }

  getLeafById(id: string): WorkspaceLeaf | null {
    for (const tree of [this.rootSplit, this.leftSplit, this.rightSplit]) {
      const found = collectLeaves(tree).find((leaf) => leaf.id === id);
      if (found) return found;
    }
    return null;
  }

  iterateAllLeaves(callback: (leaf: WorkspaceLeaf) => boolean | void): void {
    let stopped = false;
    for (const tree of [this.rootSplit, this.leftSplit, this.rightSplit]) {
      if (stopped) return;
      walkTree(tree, (item) => {
        if (!stopped && item instanceof WorkspaceLeaf && callback(item) === false) {
          stopped = true;
        }
      });
    }
  }

  getAllLeaves(): WorkspaceLeaf[] {
    return this.trees().flatMap((tree) => collectLeaves(tree));
  }

  getLeavesOfType(viewType: string): WorkspaceLeaf[] {
    return this.getAllLeaves().filter((leaf) => leaf.viewType === viewType);
  }

  private trees(): readonly [WorkspaceRoot, WorkspaceSidedock, WorkspaceSidedock] {
    return [this.rootSplit, this.leftSplit, this.rightSplit];
  }

  getMountedLeaves(): WorkspaceLeaf[] {
    const mounted: WorkspaceLeaf[] = [];
    const seen = new Set<string>();
    for (const tree of [this.rootSplit, this.leftSplit, this.rightSplit]) {
      walkTree(tree, (item) => {
        if (item instanceof WorkspaceTabs) {
          for (const leaf of item.getMountedLeaves()) {
            if (seen.has(leaf.id)) continue;
            seen.add(leaf.id);
            mounted.push(leaf);
          }
        }
      });
    }
    return mounted;
  }
  getMountedLeavesVersion(): number {
    return this.mountedLeavesVersion;
  }
  getLeaf(options: GetLeafOptions = {}): WorkspaceLeaf {
    return this.leafOps.getLeaf(options);
  }

  setActiveLeaf(leaf: WorkspaceLeaf | null, options: { focus?: boolean } = {}): void {
    const changed = this.activeLeaf !== leaf;
    this.activeLeaf = leaf;
    if (leaf) {
      const tabs = tabsOfLeaf(leaf);
      if (tabs) {
        const index = tabs.leaves.indexOf(leaf);
        if (index !== -1 && tabs.currentTab !== index) {
          tabs.setCurrentTab(index, { notify: false });
        }
      }
      sidedockOfLeaf(leaf)?.expand();
      if (this.isNavigationView(leaf.viewType)) this.mostRecentNavigationLeaf = leaf;
      if (options.focus !== false) leaf.focus();
    }
    if (changed) {
      this.onActiveLeafChange?.(leaf);
      this.handleLayoutChange();
      this.bumpVersion();
    }
  }

  revealLeaf(leaf: WorkspaceLeaf): void {
    if (!tabsOfLeaf(leaf)) return;
    sidedockOfLeaf(leaf)?.expand();
    this.setActiveLeaf(leaf);
    this.requestUpdateLayout();
  }

  detachLeavesOfType(viewType: string): void {
    for (const leaf of this.getLeavesOfType(viewType)) {
      leaf.detach();
      leaf.dispose();
    }
    this.handleLayoutChange();
  }
  splitLeaf(leaf: WorkspaceLeaf, direction: SplitDirection = "horizontal"): WorkspaceLeaf {
    return this.leafOps.splitLeaf(leaf, direction);
  }

  moveLeaf(leaf: WorkspaceLeaf, targetTabs: WorkspaceTabs, index?: number): WorkspaceLeaf {
    return this.leafOps.moveLeaf(leaf, targetTabs, index);
  }

  moveLeafToSide(leaf: WorkspaceLeaf, side: WorkspaceSide): WorkspaceLeaf {
    return this.leafOps.moveLeafToSide(leaf, side);
  }

  closeLeaf(leaf: WorkspaceLeaf): void {
    leaf.detach();
    leaf.dispose();
    this.handleLayoutChange();
  }

  /** Mod+W semantics: unpin a pinned leaf instead of closing it. */
  closeActiveOrUnpin(leaf: WorkspaceLeaf | null = this.activeLeaf): boolean {
    if (!leaf) return false;
    if (leaf.pinned) {
      leaf.setPinned(false);
      this.handleLayoutChange();
      return true;
    }
    this.closeLeaf(leaf);
    return true;
  }

  /** Move `leaf` into a new pane split from `targetTabs` along `direction`. */
  splitLeafAt(
    targetTabs: WorkspaceTabs,
    leaf: WorkspaceLeaf,
    direction: SplitDirection,
    before: boolean,
  ): WorkspaceTabs {
    return this.leafOps.splitLeafAt(targetTabs, leaf, direction, before);
  }

  serialize(): WorkspaceSnapshotV4 {
    const snapshot: WorkspaceSnapshotV4 = {
      version: WORKSPACE_SNAPSHOT_VERSION,
      main: this.rootSplit.serialize(),
      left: this.leftSplit.serialize(),
      right: this.rightSplit.serialize(),
      active: this.activeLeaf?.id ?? null,
    };
    if (this.vaultTree) snapshot.vaultTree = this.vaultTree;
    return snapshot;
  }

  hydrate(snapshot: WorkspaceSnapshotV4): void {
    this.suppressSave = true;
    try {
      const ctx = defaultHydrateContext();
      ctx.createId = this.createId;
      const oldTrees = [this.rootSplit, this.leftSplit, this.rightSplit];
      this.rootSplit = buildRoot(snapshot.main, ctx);
      this.leftSplit = buildSidedock(snapshot.left, "left", ctx);
      this.rightSplit = buildSidedock(snapshot.right, "right", ctx);
      this.vaultTree = snapshot.vaultTree;
      this.layoutShellDom();
      for (const tree of oldTrees) disposeTree(tree);
      this.leafOps.bindTree(this.rootSplit);
      this.leafOps.bindTree(this.leftSplit);
      this.leafOps.bindTree(this.rightSplit);
      this.rootSplit.pruneDegenerate();
      this.leftSplit.pruneDegenerate();
      this.rightSplit.pruneDegenerate();
      if (this.rootSplit.children.length === 0) {
        this.rootSplit.insertChild(
          new WorkspaceTabs({ id: this.createId("pane") }),
        );
      }
      this.activeLeaf = null;
      this.mostRecentNavigationLeaf = null;
      const initial =
        (snapshot.active ? this.getLeafById(snapshot.active) : null) ??
        firstTabsIn(this.rootSplit)?.getActiveLeaf() ??
        this.getAllLeaves()[0] ??
        null;
      if (initial) {
        this.activeLeaf = initial;
        if (this.isNavigationView(initial.viewType)) {
          this.mostRecentNavigationLeaf = initial;
        }
      }
      this.leafOps.resetMountedSignature();
      this.leafOps.syncLeafSubscriptions();
      this.mountedLeafIds = "";
      this.markLayoutReady();
    } finally {
      this.suppressSave = false;
    }
    this.handleLayoutChange();
    this.bumpVersion();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.store.dispose();
    this.leafOps.disposeSubscriptions();
    this.listeners.clear();
    this.readyCallbacks.clear();
    for (const tree of [this.rootSplit, this.leftSplit, this.rightSplit]) {
      disposeTree(tree);
    }
    this.leftRibbon.dispose();
    this.containerEl.remove();
  }

  /** Hold layout-change notifications across a tree mutation (no detached-leaf frame). */
  withSuppressedLayoutChange<T>(fn: () => T): T {
    const previous = this.suppressLayoutEvents;
    this.suppressLayoutEvents = true;
    try {
      return fn();
    } finally {
      this.suppressLayoutEvents = previous;
    }
  }

  private handleLayoutChange(): void {
    if (this.disposed || this.suppressLayoutEvents) return;
    this.leafOps.bindTree(this.rootSplit);
    this.leafOps.bindTree(this.leftSplit);
    this.leafOps.bindTree(this.rightSplit);
    this.syncActiveLeafValidity();
    this.requestUpdateLayout();
    this.requestLayoutChangeEvents();
    this.requestSaveLayout();
    this.leafOps.notifyLeavesIfChanged();
    this.refreshDockControls();
  }

  private syncActiveLeafValidity(): void {
    this.leafOps.syncActiveLeafValidity();
  }

  private bumpVersion(): void {
    this.changeVersion += 1;
    const ids = this.getMountedLeaves().map((leaf) => leaf.id).join("|");
    this.mountedLeavesVersion += Number(ids !== this.mountedLeafIds);
    this.mountedLeafIds = ids;
    this.listeners.forEach((listener) => listener());
  }

  private layoutShellDom(): void {
    this.containerEl.replaceChildren(
      this.leftRibbon.containerEl, this.leftSplit.containerEl,
      this.rootSplit.containerEl, this.rightSplit.containerEl,
    );
    this.refreshDockControls();
  }

  private refreshDockControls(): void {
    this.leftRibbon.refreshDockState(this.leftSplit.collapsed);
    this.rightDockToggle.refresh(!this.rightSplit.collapsed);
    const toggleOwner = !this.rightSplit.collapsed && isMacPlatformAttr()
      ? topRightTabsIn(this.rightSplit)
      : topRightTabsIn(this.rootSplit);
    if (this.rightToggleOwner !== toggleOwner) {
      this.rightToggleOwner?.setTrailingControl(null);
      this.rightToggleOwner = toggleOwner;
    }
    toggleOwner?.setTrailingControl(this.rightDockToggleEl);
    const captionEl = topRightTabsIn(
      this.rightSplit.collapsed ? this.rootSplit : this.rightSplit,
    )?.containerEl ?? null;
    if (this.captionInsetOwnerEl !== captionEl) {
      this.captionInsetOwnerEl?.classList.remove("mod-caption-inset");
      this.captionInsetOwnerEl = captionEl;
      captionEl?.classList.add("mod-caption-inset");
    }
  }
}
