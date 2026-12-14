import { DisposableStore } from "@workspace/utils";
import {
  WorkspaceParent,
  createDomElement,
  reconcileDomChildren,
  type WorkspaceItem,
} from "./WorkspaceItem";
import type { WorkspaceLeaf } from "./WorkspaceLeaf";
import {
  animateTabReflow,
  applyTabHeaderState,
  bindTabStripWheel,
  buildOverflowMenuItems,
  captureTabRects,
  createHeaderNewTabButton,
  createHeaderOverflowButton,
  leafFromTabHeader,
  openLeafContextMenu,
  positionMenuUnderButton,
  updateTabOverflowBadge,
} from "./WorkspaceMenus";
import {
  clearStackedStylesFromDOM,
  scrollStackedTabIntoView,
  syncStackedGeometry,
  updateStackedCulling,
} from "./slidingGeometry";
import type { SerializedWorkspaceTabs } from "../persistence/schema";

export interface WorkspaceTabsOptions {
  id: string;
  stacked?: boolean;
  dimension?: number | null;
}

/** Pane-level actions offered via header/overflow controls. */
export type WorkspacePaneAction =
  | "new-tab"
  | "split-right"
  | "split-down"
  | "toggle-stacked"
  | "close-all-tabs";

/**
 * A tab pane: ordered leaves, one current tab, and an imperative header.
 * The leaf owns each `tabHeaderEl`; this class only reconciles those nodes
 * into the strip (or the stacked body) and mutates their state in place.
 * Stacked panes window to the active leaf plus its immediate neighbours and
 * render distant tabs as sticky vertical spines in the horizontal track.
 */
export class WorkspaceTabs extends WorkspaceParent {
  override readonly kind = "tabs";
  protected override readonly allowSingleChild = true;
  currentTab = 0;
  stacked: boolean;
  readonly headerEl: HTMLElement;
  readonly bodyEl: HTMLElement;
  readonly innerEl: HTMLElement;
  /** Set by the owning workspace to learn about activation changes. */
  onCurrentTabChange: ((tabs: WorkspaceTabs) => void) | null = null;
  /** Set by the owning workspace; reports whether this pane holds the active leaf. */
  ownsActiveLeaf: (() => boolean) | null = null;
  /** Set by the owning workspace; handles unpin-before-close semantics. */
  onLeafCloseRequest: ((leaf: WorkspaceLeaf) => void) | null = null;
  /** Set by the owning workspace to handle overflow-menu pane actions. */
  onPaneAction: ((action: WorkspacePaneAction, tabs: WorkspaceTabs) => void) | null = null;
  /** Extension hook fired after a leaf context menu opens. */
  onLeafMenu: ((menuEl: HTMLElement, leaf: WorkspaceLeaf) => void) | null = null;
  /** Extension hook fired after the all-tabs overflow menu opens. */
  onTabGroupMenu: ((menuEl: HTMLElement, tabs: WorkspaceTabs) => void) | null = null;

  private readonly headerStore = new DisposableStore();
  private readonly scrollStore = new DisposableStore();
  private readonly menuStore = new DisposableStore();
  private readonly contextMenuStore = new DisposableStore();
  private readonly newTabEl: HTMLButtonElement;
  private readonly spacerEl: HTMLElement;
  private overflowMenuEl: HTMLElement | null = null;
  private readonly overflowButtonEl: HTMLButtonElement;
  private readonly overflowBadgeEl: HTMLElement;
  private trailingControlEl: HTMLElement | null = null;
  private contextMenuEl: HTMLElement | null = null;
  private resizeObserver: ResizeObserver | null = null;

  constructor(options: WorkspaceTabsOptions) {
    const containerEl = createDomElement("div", "workspace-tabs");
    super(options.id, containerEl);
    this.stacked = options.stacked ?? false;
    this.dimension = options.dimension ?? null;
    containerEl.classList.toggle("mod-stacked", this.stacked);

    this.headerEl = createDomElement("div", "workspace-tab-header-container sat-type-compact");
    this.headerEl.setAttribute("role", "tablist");
    this.headerEl.setAttribute("aria-label", "Open tabs");
    this.innerEl = createDomElement("div", "workspace-tab-header-container-inner");
    this.bodyEl = createDomElement("div", "workspace-tab-container");
    this.newTabEl = createHeaderNewTabButton(this.headerStore, () => this.runPaneAction("new-tab"));
    this.spacerEl = createDomElement("div", "workspace-tab-header-spacer");
    this.spacerEl.setAttribute("aria-hidden", "true");
    this.spacerEl.dataset.headerSlot = "spacer";
    const overflow = createHeaderOverflowButton(this.headerStore, false, () => {
      if (this.isOverflowMenuOpen()) this.closeOverflowMenu();
      else this.showOverflowMenu();
    });
    this.overflowButtonEl = overflow.button;
    this.overflowBadgeEl = overflow.badge;
    this.headerEl.append(this.innerEl, this.newTabEl, this.spacerEl, this.overflowButtonEl);
    containerEl.append(this.headerEl, this.bodyEl);

    bindTabStripWheel({
      store: this.scrollStore,
      innerEl: this.innerEl,
      bodyEl: this.bodyEl,
      isStacked: () => this.stacked,
      onBodyScroll: () => this.cullOffscreenLeaves(),
    });
    this.scrollStore.addEventListener(this.containerEl, "click", (event) =>
      this.onTabHeaderClick(event as MouseEvent),
    );
    this.scrollStore.addEventListener(this.containerEl, "contextmenu", (event) =>
      this.onTabHeaderContextMenu(event as MouseEvent),
    );

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.stacked) this.applyStackedGeometry();
        else this.refreshOverflowBadge();
      });
      this.resizeObserver.observe(this.headerEl);
      this.resizeObserver.observe(this.bodyEl);
    }
  }

  get leaves(): WorkspaceLeaf[] {
    return this.children as WorkspaceLeaf[];
  }

  getActiveLeaf(): WorkspaceLeaf | null {
    return this.leaves[this.currentTab] ?? null;
  }

  /** Leaves the portal mounts; stacked panes keep every leaf in flow and cull off-screen content via `.is-hidden`. */
  getMountedLeaves(): WorkspaceLeaf[] {
    return [...this.leaves];
  }

  isMounted(leaf: WorkspaceLeaf): boolean {
    return this.leaves.includes(leaf);
  }

  setTrailingControl(el: HTMLElement | null): void {
    if (this.trailingControlEl && this.trailingControlEl !== el) {
      this.trailingControlEl.remove();
    }
    this.trailingControlEl = el;
    if (el && el.parentElement !== this.headerEl) this.headerEl.append(el);
  }

  setStacked(stacked: boolean): void {
    if (this.stacked === stacked) return;
    this.stacked = stacked;
    this.containerEl.classList.toggle("mod-stacked", stacked);
    this.syncChildrenDom();
    if (this.stacked) {
      scrollStackedTabIntoView(
        this.bodyEl,
        this.stackedSpines(),
        this.stackedPanes(),
        this.currentTab,
        false,
      );
    }
    this.notifyLayoutChanged();
  }

  setCurrentTab(index: number, options: { notify?: boolean } = {}): void {
    const next = this.clampTab(index);
    const changed = next !== this.currentTab;
    this.currentTab = next;
    this.refreshHeader();
    this.refreshVisibility();
    if (this.stacked) {
      this.applyStackedGeometry();
      if (changed) {
        scrollStackedTabIntoView(
          this.bodyEl,
          this.stackedSpines(),
          this.stackedPanes(),
          this.currentTab,
          true,
        );
      }
    }
    if (changed && options.notify !== false) {
      this.onCurrentTabChange?.(this);
    }
    if (changed) this.notifyLayoutChanged();
  }

  activateLeaf(leaf: WorkspaceLeaf): void {
    const index = this.leaves.indexOf(leaf);
    if (index !== -1) this.setCurrentTab(index);
  }

  requestCloseLeaf(leaf: WorkspaceLeaf): void {
    if (this.onLeafCloseRequest) this.onLeafCloseRequest(leaf);
    else leaf.detach();
  }

  override insertChild(child: WorkspaceItem, index?: number): void {
    if (child.parent === this) { this.moveChild(child, index); return; }
    const hadLeaves = this.leaves.length > 0;
    const previousTab = this.currentTab;
    const at = index === undefined ? this.leaves.length : Math.min(Math.max(0, index), this.leaves.length);
    if (hadLeaves && at <= previousTab) {
      this.currentTab = Math.min(this.currentTab + 1, this.leaves.length);
    }
    super.insertChild(child, index);
    if (this.currentTab !== previousTab) {
      this.refreshHeader(); this.refreshVisibility();
      if (this.stacked) this.applyStackedGeometry();
    }
  }

  override moveChild(child: WorkspaceItem, index?: number): void {
    const held = this.leaves[this.currentTab] ?? null;
    const from = this.children.indexOf(child);
    const len = this.children.length;
    if (held && from !== -1 && len > 0) {
      const target = index === undefined || index >= len ? len - 1 : Math.max(0, index);
      if (held === child) this.currentTab = target;
      else {
        const heldIdx = this.leaves.indexOf(held);
        const shifted = heldIdx - (from < heldIdx ? 1 : 0);
        this.currentTab = shifted + (target <= shifted ? 1 : 0);
      }
    }
    super.moveChild(child, index);
    const heldIndex = held ? this.leaves.indexOf(held) : -1;
    if (heldIndex !== -1) this.currentTab = heldIndex;
    this.refreshHeader(); this.refreshVisibility();
    if (this.stacked) this.applyStackedGeometry();
  }

  override removeChild(child: WorkspaceItem, options?: { notify?: boolean }): void {
    const paneOwnedActiveLeaf = this.ownsActiveLeaf ? this.ownsActiveLeaf() : true;
    const removedIndex = this.leaves.indexOf(child as WorkspaceLeaf);
    const previousTab = this.currentTab;
    const wasCurrent = removedIndex === previousTab;
    const nextLen = Math.max(0, this.leaves.length - (removedIndex === -1 ? 0 : 1));
    if (nextLen === 0) this.currentTab = 0;
    else if (wasCurrent) this.currentTab = Math.min(previousTab, nextLen - 1);
    else if (removedIndex !== -1 && removedIndex < previousTab) this.currentTab = previousTab - 1;
    else this.currentTab = Math.min(previousTab, nextLen - 1);
    super.removeChild(child);
    if (this.leaves.length === 0) return;
    if (wasCurrent && paneOwnedActiveLeaf && options?.notify !== false) this.onCurrentTabChange?.(this);
  }

  protected override onEmptied(): void {
    if (this.parent instanceof WorkspaceParent && this.parent.kind === "root" && this.parent.children.length === 1) return;
    super.onEmptied();
  }

  override syncChildrenDom(): void {
    const panes = this.stackedPanes();
    if (this.stacked) {
      const nodes: HTMLElement[] = [];
      for (const leaf of this.leaves) {
        nodes.push(leaf.tabHeaderEl, leaf.containerEl);
      }
      reconcileDomChildren(this.bodyEl, nodes);
    } else {
      clearStackedStylesFromDOM(panes, this.stackedSpines());
      reconcileDomChildren(this.bodyEl, panes);
    }
    this.refreshHeader();
    this.refreshVisibility();
    if (this.stacked) this.applyStackedGeometry();
  }

  override recomputeChildrenDimensions(): void {
    this.refreshVisibility();
    if (this.stacked) this.applyStackedGeometry();
    for (const leaf of this.leaves) leaf.onResize();
  }

  /**
   * Update the strip in place. Leaf tab nodes keep exact DOM identity: the
   * reconciler only moves them, and state changes touch classes/attributes.
   * Geometry sampling is phased ahead of the DOM writes in each step.
   */
  refreshHeader(): void {
    const prevRects = this.stacked
      ? new Map<string, DOMRect>()
      : captureTabRects(this.innerEl);
    const inSidedock = this.isInSidedock();
    this.newTabEl.hidden = inSidedock || this.leaves.length === 0;
    this.overflowButtonEl.hidden = this.leaves.length === 0;
    if (this.stacked) {
      reconcileDomChildren(this.innerEl, []);
    } else {
      reconcileDomChildren(
        this.innerEl,
        this.leaves.map((leaf) => leaf.tabHeaderEl),
      );
      animateTabReflow(this.innerEl, prevRects);
    }
    this.leaves.forEach((leaf, index) =>
      applyTabHeaderState(
        leaf,
        index,
        this.currentTab,
        this.stacked,
      ),
    );
    if (!this.stacked) this.refreshOverflowBadge();
    if (this.overflowMenuEl) {
      if (this.leaves.length === 0) {
        this.closeOverflowMenu();
      } else {
        if (!this.overflowMenuEl.isConnected) {
          this.containerEl.append(this.overflowMenuEl);
        }
        positionMenuUnderButton(
          this.containerEl,
          this.overflowButtonEl,
          this.overflowMenuEl,
        );
        this.syncOverflowMenu();
      }
    }
  }

  showOverflowMenu(): void {
    if (this.leaves.length === 0) return;
    if (!this.overflowMenuEl) {
      this.overflowMenuEl = createDomElement(
        "div",
        "workspace-tab-overflow-menu sat-type-compact",
      );
      this.overflowMenuEl.setAttribute("role", "menu");
      this.overflowMenuEl.setAttribute("aria-label", "All tabs");
    }
    if (!this.overflowMenuEl.isConnected) {
      this.containerEl.append(this.overflowMenuEl);
    }
    positionMenuUnderButton(
      this.containerEl,
      this.overflowButtonEl,
      this.overflowMenuEl,
    );
    this.syncOverflowMenu();
    this.overflowButtonEl.setAttribute("aria-expanded", "true");
    if (this.overflowMenuEl) this.onTabGroupMenu?.(this.overflowMenuEl, this);
    this.menuStore.clear();
    this.menuStore.addEventListener(document, "pointerdown", (event) => {
      const target = event.target as Node | null;
      if (target && this.overflowMenuEl?.contains(target)) return;
      if (target && this.overflowButtonEl.contains(target)) return;
      this.closeOverflowMenu();
    });
    this.menuStore.addEventListener(document, "keydown", (event) => {
      if ((event as KeyboardEvent).key === "Escape") {
        this.closeOverflowMenu();
      }
    });
  }

  closeOverflowMenu(): void {
    this.menuStore.clear();
    this.overflowMenuEl?.remove();
    this.overflowMenuEl = null;
    this.overflowButtonEl.setAttribute("aria-expanded", "false");
  }

  isOverflowMenuOpen(): boolean {
    return this.overflowMenuEl !== null;
  }

  override serialize(): SerializedWorkspaceTabs {
    const node: SerializedWorkspaceTabs = {
      id: this.id,
      type: "tabs",
      currentTab: this.leaves.length === 0 ? 0 : this.clampTab(this.currentTab),
      children: this.leaves.map((leaf) => leaf.serialize()) as SerializedWorkspaceTabs["children"],
    };
    if (this.dimension !== null) node.dimension = this.dimension;
    if (this.stacked) node.stacked = true;
    return node;
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.headerStore.dispose();
    this.scrollStore.dispose();
    this.menuStore.dispose();
    this.contextMenuStore.dispose();
    this.contextMenuEl?.remove();
    this.closeOverflowMenu();
    super.dispose();
  }

  private clampTab(index: number): number {
    if (this.leaves.length === 0) return 0;
    return Math.min(Math.max(0, index), this.leaves.length - 1);
  }

  private stackedSpines(): HTMLElement[] {
    return this.leaves.map((leaf) => leaf.tabHeaderEl);
  }

  private stackedPanes(): HTMLElement[] {
    return this.leaves.map((leaf) => leaf.containerEl);
  }

  private applyStackedGeometry(): void {
    syncStackedGeometry(this.bodyEl, this.stackedSpines(), this.stackedPanes(), this.currentTab);
  }

  private cullOffscreenLeaves(): void {
    updateStackedCulling(this.bodyEl, this.stackedSpines(), this.stackedPanes(), this.currentTab);
  }

  private refreshOverflowBadge(): void {
    updateTabOverflowBadge(
      this.headerEl,
      this.stackedSpines(),
      this.overflowButtonEl,
      this.overflowBadgeEl,
      this.isInSidedock(),
    );
  }

  private onTabHeaderClick(event: MouseEvent): void {
    const leaf = leafFromTabHeader(this.leaves, event);
    if (leaf) this.activateLeaf(leaf);
  }

  private onTabHeaderContextMenu(event: MouseEvent): void {
    const leaf = leafFromTabHeader(this.leaves, event);
    if (!leaf) return;
    event.preventDefault();
    event.stopPropagation();
    this.closeOverflowMenu();
    this.contextMenuEl?.remove();
    this.contextMenuEl = openLeafContextMenu({
      tabs: this,
      containerEl: this.containerEl,
      leaf,
      clientX: event.clientX,
      clientY: event.clientY,
      inSidedock: this.isInSidedock(),
      store: this.contextMenuStore,
      onCloseLeaf: (target) => this.requestCloseLeaf(target),
      onSplit: (_target, direction) => this.runPaneAction(direction),
      onOpened: (menu) => this.onLeafMenu?.(menu, leaf),
    });
  }

  private isInSidedock(): boolean {
    let current = this.parent as (WorkspaceItem & { parent?: WorkspaceItem | null }) | null;
    while (current) {
      if (current.kind === "sidedock") return true;
      current = (current.parent as (WorkspaceItem & { parent?: WorkspaceItem | null }) | null) ?? null;
    }
    return this.containerEl.closest(".mod-sidedock") !== null;
  }

  private runPaneAction(action: WorkspacePaneAction): void {
    if (this.onPaneAction) this.onPaneAction(action, this);
    else if (action === "toggle-stacked") this.setStacked(!this.stacked);
  }

  private syncOverflowMenu(): void {
    if (!this.overflowMenuEl) return;
    buildOverflowMenuItems({
      menuEl: this.overflowMenuEl,
      leaves: this.leaves,
      currentTab: this.currentTab,
      stacked: this.stacked,
      inSidedock: this.isInSidedock(),
      onSelectLeaf: (index) => this.setCurrentTab(index),
      onPaneAction: (action) => this.runPaneAction(action),
      onCloseMenu: () => this.closeOverflowMenu(),
    });
  }

  private refreshVisibility(): void {
    this.currentTab = this.clampTab(this.currentTab);
    this.leaves.forEach((leaf, index) => {
      const active = index === this.currentTab;
      leaf.containerEl.hidden = !this.stacked && !active;
      leaf.containerEl.classList.toggle("mod-active", active);
    });
  }
}
