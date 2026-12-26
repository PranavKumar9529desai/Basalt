import { DisposableStore, RunOnceScheduler } from "@workspace/utils";
import { WorkspaceFrameChrome } from "./WorkspaceFrameChrome";
import { createDockToggleControl, WorkspaceRibbon, type DockToggleControl } from "./WorkspaceRibbon";
import { WorkspaceItem, WorkspaceParent, createDomElement, createWorkspaceId } from "./WorkspaceItem";
import { WorkspaceLeaf } from "./WorkspaceLeaf";
import { WorkspaceSidedock } from "./WorkspaceSidedock";
import { WorkspaceRoot, type SplitDirection } from "./WorkspaceSplit";
import { WorkspaceTabs, type WorkspacePaneAction } from "./WorkspaceTabs";
import { activeNoteOf } from "./activeNote";
import {
  buildRoot, buildSidedock, collectLeaves, disposeTree, firstTabsIn, getAdjacentLeafImpl, getLeafImpl,
  leafFromEvent, moveLeafImpl, moveLeafToSideImpl, sidedockOfLeaf, splitLeafAtImpl,
  splitLeafImpl, splitLeafToNewLeaf, ensureSideLeafImpl, ensureSideTabsImpl, syncActiveLeafValidityImpl,
  tabsOfLeaf, walkTree, type AdjacentDirection,
} from "./workspaceLayout";
import type { WorkspaceEventSink, WorkspaceLayoutChangeKind } from "./workspaceEvents";
import { WORKSPACE_SNAPSHOT_VERSION, type WorkspaceSnapshotV5 } from "../persistence/schema";
import { emptyLeafState, ensureMainPaneOccupied } from "./emptyTab";
import { WorkspacePersistenceController } from "../persistence/PersistenceController";
import { createDefaultWorkspaceSnapshot, hydrateWorkspaceSnapshot } from "../persistence/hydrate";
import { saveWorkspaceSnapshot } from "../persistence/snapshotPayload";

export interface GetLeafOptions { viewType?: string; state?: Record<string, unknown>; newTab?: boolean; split?: boolean; direction?: SplitDirection; leaf?: WorkspaceLeaf; }
export type WorkspaceSide = "main" | "left" | "right";
export type WorkspacePaneDirection = AdjacentDirection;

export interface WorkspaceViewsLike { isNavigation(type: string): boolean | undefined; get?(type: string): { title?: string; name?: string } | undefined; getIcon?(type: string): string | undefined; getTitle?(type: string): string | undefined; }
export interface WorkspacePersistenceLike { schedule(): void; markLayoutReady(): void; flush?(options?: { forceHarvest?: boolean }): Promise<unknown>; }
export interface WorkspaceOptions {
  views?: WorkspaceViewsLike;
  persistence?: WorkspacePersistenceLike;
  saveLayout?: (snapshot: WorkspaceSnapshotV5) => void | Promise<void>;
  createId?: (prefix: string) => string;
  events?: WorkspaceEventSink;
  onLeafMenu?: (menuEl: HTMLElement, leaf: WorkspaceLeaf) => void;
  onTabGroupMenu?: (menuEl: HTMLElement, tabs: WorkspaceTabs) => void;
  onBeforeCloseLeaf?: (leaf: WorkspaceLeaf) => void;
}

export class Workspace {
  static readonly PersistenceController = WorkspacePersistenceController;
  static readonly createDefaultWorkspaceSnapshot = createDefaultWorkspaceSnapshot;
  static readonly hydrateWorkspaceSnapshot = hydrateWorkspaceSnapshot;
  static readonly saveWorkspaceSnapshot = saveWorkspaceSnapshot;
  readonly containerEl: HTMLElement;
  rootSplit: WorkspaceRoot;
  leftSplit: WorkspaceSidedock;
  rightSplit: WorkspaceSidedock;
  readonly leftRibbon: WorkspaceRibbon;
  readonly rightDockToggleEl: HTMLButtonElement;
  activeLeaf: WorkspaceLeaf | null = null;
  mostRecentNavigationLeaf: WorkspaceLeaf | null = null;
  openFolders: string[] | undefined;
  get ribbon(): WorkspaceRibbon { return this.leftRibbon; }

  private readonly views: WorkspaceViewsLike | undefined;
  private readonly persistence: WorkspacePersistenceLike | undefined;
  private readonly saveLayoutFn: WorkspaceOptions["saveLayout"];
  private readonly createId: (prefix: string) => string;
  private readonly events: WorkspaceEventSink | undefined;
  private readonly onLeafMenu: WorkspaceOptions["onLeafMenu"];
  private readonly onTabGroupMenu: WorkspaceOptions["onTabGroupMenu"];
  private readonly onBeforeCloseLeaf: WorkspaceOptions["onBeforeCloseLeaf"];
  private readonly store = new DisposableStore();
  private readonly leafMenuListeners = new Set<(menuEl: HTMLElement, leaf: WorkspaceLeaf) => void>();
  private readonly tabGroupMenuListeners = new Set<(menuEl: HTMLElement, tabs: WorkspaceTabs) => void>();
  private readonly saveScheduler = new RunOnceScheduler(() => void this.saveLayoutFn?.(this.serialize()), 1000);
  private readonly boundItems = new WeakSet<object>();
  private readonly leafStateSubscriptions = new Map<string, { dispose(): void }>();
  private ready = false;
  private readyCallbacks = new Set<() => void>();
  private disposed = false;
  private suppressSave = false;
  private suppressLayoutEvents = false;
  private readonly rightDockToggle: DockToggleControl;
  private readonly frameChrome: WorkspaceFrameChrome;
  private updateQueued = false;
  private mountedSignature = "";
  private activeNote: { path: string; name: string } | null = null;

  constructor(options: WorkspaceOptions = {}) {
    this.views = options.views;
    this.persistence = options.persistence;
    this.saveLayoutFn = options.saveLayout;
    this.createId = options.createId ?? ((prefix) => createWorkspaceId(prefix));
    this.events = options.events;
    this.onLeafMenu = options.onLeafMenu;
    this.onTabGroupMenu = options.onTabGroupMenu;
    this.onBeforeCloseLeaf = options.onBeforeCloseLeaf;
    this.containerEl = createDomElement("div", "workspace-layout workspace");
    this.leftRibbon = new WorkspaceRibbon();
    this.leftRibbon.onToggleLeftDock = () => this.leftSplit.toggle();
    this.rightDockToggle = createDockToggleControl({
      side: "right",
      className: "sidebar-toggle-button workspace-dock-toggle mod-right basalt-no-drag-region sat-type-label",
      initialExpanded: false,
      store: this.store,
      onClick: () => this.rightSplit.toggle(),
    });
    this.rightDockToggleEl = this.rightDockToggle.el;
    this.frameChrome = new WorkspaceFrameChrome(this, this.rightDockToggle);
    this.rootSplit = new WorkspaceRoot(this.createId("root"));
    this.rootSplit.insertChild(new WorkspaceTabs({ id: this.createId("pane") }));
    this.leftSplit = new WorkspaceSidedock({ id: this.createId("sidedock-left"), side: "left", collapsed: false });
    this.rightSplit = new WorkspaceSidedock({ id: this.createId("sidedock-right"), side: "right", collapsed: true });
    this.layoutShellDom();
    this.bindTree(this.rootSplit);
    this.bindTree(this.leftSplit);
    this.bindTree(this.rightSplit);
    this.store.add(this.saveScheduler);
    this.store.addEventListener(this.containerEl, "keydown", (event) => this.handleKeydown(event as KeyboardEvent));
    this.store.addEventListener(this.containerEl, "focusin", (event) => {
      const leaf = leafFromEvent(event, (id) => this.getLeafById(id));
      if (leaf && leaf !== this.activeLeaf) this.setActiveLeaf(leaf, { focus: false });
    });
  }

  get layoutReady(): boolean { return this.ready; }
  nextId(prefix: string): string { return this.createId(prefix); }
  attachTo(host: HTMLElement): void {
    host.append(this.containerEl);
    this.requestUpdateLayout();
  }
  onLayoutReady(callback: () => void): () => void {
    if (this.ready) { callback(); return () => {}; }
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
      for (const tree of this.trees()) walkTree(tree, (i) => { if (i instanceof WorkspaceParent) i.recomputeChildrenDimensions(); });
      this.frameChrome.update();
    });
  }
  requestSaveLayout(): void {
    if (this.disposed || this.suppressSave) return;
    if (this.persistence) return void this.persistence.schedule();
    if (this.saveLayoutFn) this.saveScheduler.schedule();
  }
  async flushSaveLayout(options: { forceHarvest?: boolean } = {}): Promise<unknown> {
    if (this.persistence?.flush) return this.persistence.flush(options);
    this.saveScheduler.cancel();
    if (!this.saveLayoutFn) return "clean";
    await this.saveLayoutFn(this.serialize());
    return "written";
  }
  isNavigationView(viewType: string): boolean { return this.views?.isNavigation(viewType) ?? true; }
  resolveViewIcon(viewType: string): string | undefined { return this.views?.getIcon?.(viewType); }
  resolveViewTitle(viewType: string): string | undefined { return this.views?.getTitle?.(viewType); }
  getActiveNote(): { path: string; name: string } | null { return activeNoteOf(this); }
  getLeafById(id: string): WorkspaceLeaf | null {
    let found: WorkspaceLeaf | null = null;
    this.iterateLeaves((leaf) => {
      if (leaf.id === id) { found = leaf; return false; }
      return true;
    });
    return found;
  }
  private walkAll(visit: (item: WorkspaceItem) => boolean | void): void {
    let stopped = false;
    for (const tree of this.trees()) {
      if (stopped) return;
      walkTree(tree, (item) => { if (!stopped && visit(item) === false) stopped = true; });
    }
  }
  iterateLeaves(callback: (leaf: WorkspaceLeaf) => boolean | void): void {
    this.walkAll((item) => (item instanceof WorkspaceLeaf ? callback(item) : true));
  }
  iterateAllLeaves(callback: (leaf: WorkspaceLeaf) => boolean | void): void { this.iterateLeaves(callback); }
  iterateTabs(callback: (tabs: WorkspaceTabs) => boolean | void): void {
    this.walkAll((item) => (item instanceof WorkspaceTabs ? callback(item) : true));
  }
  getAllLeaves(): WorkspaceLeaf[] { return this.trees().flatMap((tree) => collectLeaves(tree)); }
  getLeavesOfType(viewType: string): WorkspaceLeaf[] { return this.getAllLeaves().filter((l) => l.viewType === viewType); }
  private trees(): readonly [WorkspaceRoot, WorkspaceSidedock, WorkspaceSidedock] { return [this.rootSplit, this.leftSplit, this.rightSplit]; }
  getMountedLeaves(): WorkspaceLeaf[] {
    const mounted: WorkspaceLeaf[] = [];
    const seen = new Set<string>();
    this.iterateTabs((tabs) => {
      for (const leaf of tabs.getMountedLeaves()) {
        if (seen.has(leaf.id)) continue;
        seen.add(leaf.id);
        mounted.push(leaf);
      }
      return true;
    });
    return mounted;
  }
  getLeaf(options: GetLeafOptions = {}): WorkspaceLeaf { return getLeafImpl(this, options); }
  setActiveLeaf(leaf: WorkspaceLeaf | null, options: { focus?: boolean; expandDock?: boolean } = {}): void {
    const previous = this.activeLeaf;
    const changed = previous !== leaf;
    this.activeLeaf = leaf;
    if (leaf) {
      this.bindItem(leaf);
      const tabs = tabsOfLeaf(leaf);
      if (tabs) {
        this.bindItem(tabs);
        const index = tabs.leaves.indexOf(leaf);
        if (index !== -1 && tabs.currentTab !== index) tabs.setCurrentTab(index, { notify: false });
      }
      if (options.expandDock !== false) sidedockOfLeaf(leaf)?.expand();
      if (this.isNavigationView(leaf.viewType)) this.mostRecentNavigationLeaf = leaf;
      if (options.focus === true) leaf.focus();
    }
    if (changed) {
      this.events?.emit("workspace:active-leaf-changed", {
        previousLeafId: previous?.id ?? null,
        activeLeafId: leaf?.id ?? null,
      });
      this.requestSaveLayout();
    }
    this.syncActiveNote(previous?.id ?? null);
  }
  revealLeaf(leaf: WorkspaceLeaf): void {
    this.bindItem(leaf);
    if (!tabsOfLeaf(leaf)) return;
    sidedockOfLeaf(leaf)?.expand();
    this.setActiveLeaf(leaf);
  }
  detachLeavesOfType(viewType: string): void {
    for (const leaf of this.getLeavesOfType(viewType)) { leaf.detach(); leaf.dispose(); } this.handleLayoutChange();
  }

  splitLeaf(leaf: WorkspaceLeaf, direction: SplitDirection = "horizontal"): WorkspaceLeaf {
    return splitLeafImpl(this, leaf, direction);
  }
  moveLeaf(leaf: WorkspaceLeaf, targetTabs: WorkspaceTabs, index?: number): WorkspaceLeaf {
    return moveLeafImpl(this, leaf, targetTabs, index);
  }
  moveLeafToSide(leaf: WorkspaceLeaf, side: WorkspaceSide): WorkspaceLeaf {
    return moveLeafToSideImpl(this, leaf, side);
  }
  ensureSideTabs(side: WorkspaceSide): WorkspaceTabs { return ensureSideTabsImpl(this, side); }
  ensureSideLeaf(side: WorkspaceSide, viewType?: string, state?: Record<string, unknown>): WorkspaceLeaf {
    return ensureSideLeafImpl(this, side, viewType, state);
  }
  getAdjacentLeafInDirection(
    leafOrDirection: WorkspaceLeaf | WorkspacePaneDirection,
    direction?: WorkspacePaneDirection,
  ): WorkspaceLeaf | null { return getAdjacentLeafImpl(this, leafOrDirection, direction); }
  closeLeaf(leaf: WorkspaceLeaf): void {
    this.onBeforeCloseLeaf?.(leaf);
    leaf.detach();
    leaf.dispose();
    this.handleLayoutChange();
  }
  closeActiveOrUnpin(leaf: WorkspaceLeaf | null = this.activeLeaf): boolean {
    if (!leaf) return false;
    if (leaf.pinned) { leaf.setPinned(false); this.handleLayoutChange(); return true; }
    this.closeLeaf(leaf);
    return true;
  }
  splitLeafAt(targetTabs: WorkspaceTabs, leaf: WorkspaceLeaf, direction: SplitDirection, before: boolean): WorkspaceTabs {
    return splitLeafAtImpl(this, targetTabs, leaf, direction, before);
  }
  serialize(): WorkspaceSnapshotV5 {
    const snapshot: WorkspaceSnapshotV5 = {
      version: WORKSPACE_SNAPSHOT_VERSION, main: this.rootSplit.serialize(),
      left: this.leftSplit.serialize(), right: this.rightSplit.serialize(), active: this.activeLeaf?.id ?? null,
    };
    if (this.openFolders !== undefined) snapshot.openFolders = [...this.openFolders];
    return snapshot;
  }
  deserializeLayout(snapshot: WorkspaceSnapshotV5): void { this.hydrate(snapshot); }
  hydrate(snapshot: WorkspaceSnapshotV5): void {
    this.suppressSave = true;
    this.saveScheduler.cancel();
    try {
      const oldTrees = [this.rootSplit, this.leftSplit, this.rightSplit];
      this.clearLeafStateSubscriptions();
      this.rootSplit = buildRoot(snapshot.main, this.createId);
      this.leftSplit = buildSidedock(snapshot.left, "left", this.createId);
      this.rightSplit = buildSidedock(snapshot.right, "right", this.createId);
      this.openFolders = snapshot.openFolders ? [...snapshot.openFolders] : undefined;
      this.layoutShellDom();
      for (const tree of oldTrees) disposeTree(tree);
      const leaves = this.trees().flatMap((tree) => this.bindTree(tree));
      for (const tree of this.trees()) tree.pruneDegenerate();
      ensureMainPaneOccupied(this);
      this.activeLeaf = null;
      this.mostRecentNavigationLeaf = null;
      this.mountedSignature = "";
      this.activeNote = null;
      const byId = new Map<string, WorkspaceLeaf>();
      for (const leaf of leaves) if (!byId.has(leaf.id)) byId.set(leaf.id, leaf);
      const initial =
        (snapshot.active ? byId.get(snapshot.active) : undefined) ??
        firstTabsIn(this.rootSplit)?.getActiveLeaf() ??
        leaves[0] ??
        null;
      if (initial) this.withSuppressedLayoutChange(() => this.setActiveLeaf(initial, { focus: false, expandDock: false }));
      this.handleLayoutChange("hydrate");
      this.markLayoutReady();
    } finally {
      this.suppressSave = false;
    }
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.store.dispose();
    this.clearLeafStateSubscriptions();
    this.leafMenuListeners.clear();
    this.tabGroupMenuListeners.clear();
    this.readyCallbacks.clear();
    for (const tree of this.trees()) disposeTree(tree);
    this.leftRibbon.dispose();
    this.containerEl.remove();
  }
  withSuppressedLayoutChange<T>(fn: () => T): T {
    const previous = this.suppressLayoutEvents;
    this.suppressLayoutEvents = true;
    try { return fn(); } finally { this.suppressLayoutEvents = previous; }
  }

  createTabs(): WorkspaceTabs {
    const tabs = new WorkspaceTabs({ id: this.createId("pane") });
    this.bindItem(tabs);
    return tabs;
  }
  createLeaf(viewType: string, state?: Record<string, unknown>): WorkspaceLeaf {
    const leaf = new WorkspaceLeaf({
      id: this.createId("leaf"),
      viewType,
      state: viewType === "empty" ? emptyLeafState(state) : state ?? {},
      getIcon: (type) => this.resolveViewIcon(type),
      getTitle: (type) => this.resolveViewTitle(type),
    });
    this.bindItem(leaf);
    return leaf;
  }
  ensureRootTabs(): WorkspaceTabs {
    let tabs = firstTabsIn(this.rootSplit);
    if (!tabs) { tabs = this.createTabs(); this.rootSplit.insertChild(tabs); }
    return tabs;
  }
  private handleKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest?.(".workspace-tab-overflow-menu")) return;
    if (target?.closest?.("input, textarea, select, [contenteditable], [role=\"dialog\"]")) return;
    const active = this.activeLeaf;
    if (
      active &&
      !this.isNavigationView(active.viewType) &&
      this.mostRecentNavigationLeaf &&
      this.mostRecentNavigationLeaf !== active
    ) {
      event.preventDefault();
      this.setActiveLeaf(this.mostRecentNavigationLeaf);
    }
  }
  private handlePaneAction(action: WorkspacePaneAction, tabs: WorkspaceTabs): void {
    if (action === "new-tab") {
      const created = this.createLeaf("empty");
      tabs.insertChild(created);
      this.setActiveLeaf(created);
      return;
    }
    if (action === "toggle-stacked") { tabs.setStacked(!tabs.stacked); return; }
    if (action === "close-all-tabs") {
      for (const leaf of tabs.leaves.filter((candidate) => !candidate.pinned)) this.closeLeaf(leaf);
      return;
    }
    const active = tabs.getActiveLeaf();
    if (!active) return;
    const created = splitLeafToNewLeaf(this, active, "empty", {}, action === "split-down" ? "vertical" : "horizontal");
    this.setActiveLeaf(created);
    this.handleLayoutChange();
  }
  private bindTree(tree: WorkspaceItem): WorkspaceLeaf[] {
    tree.layoutChangeListener = (kind) => this.handleLayoutChange(kind);
    const leaves: WorkspaceLeaf[] = [];
    walkTree(tree, (item) => { this.bindItem(item); if (item instanceof WorkspaceLeaf) leaves.push(item); });
    return leaves;
  }
  on(event: "leaf-menu", handler: (menuEl: HTMLElement, leaf: WorkspaceLeaf) => void): () => void;
  on(event: "tab-group-menu", handler: (menuEl: HTMLElement, tabs: WorkspaceTabs) => void): () => void;
  on(event: "leaf-menu" | "tab-group-menu", handler: ((menuEl: HTMLElement, target: never) => void)): () => void {
    const set = (event === "leaf-menu" ? this.leafMenuListeners : this.tabGroupMenuListeners) as Set<typeof handler>;
    set.add(handler);
    return () => { set.delete(handler); };
  }
  bindItem(item: WorkspaceItem): void {
    if (this.boundItems.has(item)) return;
    this.boundItems.add(item);
    if (item instanceof WorkspaceLeaf) {
      item.onCloseRequest = (leaf) => this.closeActiveOrUnpin(leaf);
      item.setViewResolvers((type) => this.resolveViewIcon(type), (type) => this.resolveViewTitle(type));
      this.bindLeafState(item);
    } else if (item instanceof WorkspaceSidedock) {
      item.onDockStateChange = () => {
        if (!this.disposed) this.frameChrome.update();
        this.handleLayoutChange("dock");
      };
    } else if (item instanceof WorkspaceTabs) {
      item.refreshHeader();
      item.ownsActiveLeaf = () => this.activeLeaf !== null && item.leaves.includes(this.activeLeaf);
      item.onCurrentTabChange = (tabs) => {
        const leaf = tabs.getActiveLeaf();
        if (leaf) this.setActiveLeaf(leaf, { focus: false });
      };
      item.onTabsChanged = (kind) => {
        this.events?.emit("workspace:tabs-changed", { paneId: item.id, kind });
        this.requestSaveLayout();
      };
      item.onLeafCloseRequest = (leaf) => this.closeActiveOrUnpin(leaf);
      item.onLeafMenu = (menu, leaf) => { this.onLeafMenu?.(menu, leaf); this.leafMenuListeners.forEach((fn) => fn(menu, leaf)); };
      item.onTabGroupMenu = (menu, tabs) => { this.onTabGroupMenu?.(menu, tabs); this.tabGroupMenuListeners.forEach((fn) => fn(menu, tabs)); };
      item.onPaneAction = (action, tabs) => this.handlePaneAction(action, tabs);
      for (const leaf of item.leaves) this.bindItem(leaf);
    }
  }
  private bindLeafState(leaf: WorkspaceLeaf): void {
    if (this.leafStateSubscriptions.has(leaf.id)) return;
    this.leafStateSubscriptions.set(
      leaf.id,
      leaf.onDidChangeState(() => this.handleLeafStateChange(leaf)),
    );
  }
  private clearLeafStateSubscriptions(): void {
    for (const subscription of this.leafStateSubscriptions.values()) {
      subscription.dispose();
    }
    this.leafStateSubscriptions.clear();
  }
  private syncLeafStateSubscriptions(leaves: readonly WorkspaceLeaf[]): void {
    const ids = new Set(leaves.map((leaf) => leaf.id));
    for (const [id, subscription] of Array.from(this.leafStateSubscriptions)) {
      if (ids.has(id)) continue;
      subscription.dispose();
      this.leafStateSubscriptions.delete(id);
    }
    for (const leaf of leaves) this.bindLeafState(leaf);
  }
  private syncActiveNote(previousLeafId: string | null = this.activeLeaf?.id ?? null): void {
    const next = activeNoteOf(this);
    if (
      next?.path === this.activeNote?.path &&
      next?.name === this.activeNote?.name
    ) {
      return;
    }
    this.activeNote = next;
    this.events?.emit("workspace:active-note-changed", {
      previousLeafId,
      activeLeafId: this.activeLeaf?.id ?? null,
    });
  }
  private handleLeafStateChange(leaf: WorkspaceLeaf): void {
    if (this.disposed) return;
    this.syncActiveLeafValidity();
    this.syncActiveNote(leaf.id);
    this.requestSaveLayout();
  }
  private syncMountedLeaves(): void {
    const leaves = this.getAllLeaves();
    const signature = leaves.map((leaf) => leaf.id).join("|");
    this.syncLeafStateSubscriptions(leaves);
    if (signature === this.mountedSignature) return;
    this.mountedSignature = signature;
    this.events?.emit("workspace:leaves-changed", { kind: "mounted" });
  }
  private refreshAllLeafVisibility(): void {
    this.iterateLeaves((leaf) => { leaf.refreshVisibility(); });
  }
  handleLayoutChange(kind: WorkspaceLayoutChangeKind = "split"): void {
    if (this.disposed || this.suppressLayoutEvents) return;
    ensureMainPaneOccupied(this);
    this.syncActiveLeafValidity();
    this.requestUpdateLayout();
    this.requestSaveLayout();
    this.syncMountedLeaves();
    this.syncActiveNote();
    this.refreshAllLeafVisibility();
    this.events?.emit("workspace:layout-changed", { kind });
  }
  private syncActiveLeafValidity(): void { syncActiveLeafValidityImpl(this); }
  private layoutShellDom(): void {
    this.containerEl.replaceChildren(
      this.leftRibbon.containerEl, this.leftSplit.containerEl,
      this.rootSplit.containerEl, this.rightSplit.containerEl,
    );
    this.frameChrome.update();
  }
}
