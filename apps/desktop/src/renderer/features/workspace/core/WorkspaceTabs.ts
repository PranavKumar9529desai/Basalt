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
  buildOverflowMenuItems,
  captureTabRects,
  createHeaderNewTabButton,
  createHeaderOverflowButton,
  createHeaderTabItem,
  openTabContextMenu,
  positionMenuUnderButton,
  updateTabOverflowBadge,
} from "./tabMenus";
import { clearStackedStylesFromDOM } from "./slidingGeometry";
import {
  buildStackedSpines,
  scrollStackedTabIntoView,
  syncStackedGeometry,
  updateStackedCulling,
  updateStackedSpineActive,
} from "./stackedDom";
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
 * Non-stacked panes keep every leaf mounted (inactive ones hidden); stacked
 * panes window to the active leaf plus its immediate neighbours and render
 * distant tabs as spine proxies in the header.
 */
export class WorkspaceTabs extends WorkspaceParent {
  override readonly kind = "tabs";
  protected override readonly allowSingleChild = true;
  currentTab = 0;
  stacked: boolean;
  readonly headerEl: HTMLElement;
  readonly bodyEl: HTMLElement;
  /** Set by the owning workspace to learn about activation changes. */
  onCurrentTabChange: ((tabs: WorkspaceTabs) => void) | null = null;
  /** Set by the owning workspace; handles unpin-before-close semantics. */
  onLeafCloseRequest: ((leaf: WorkspaceLeaf) => void) | null = null;
  /** Set by the owning workspace to handle overflow-menu pane actions. */
  onPaneAction: ((action: WorkspacePaneAction, tabs: WorkspaceTabs) => void) | null = null;

  private readonly headerStore = new DisposableStore();
  private readonly stackedStore = new DisposableStore();
  private readonly scrollStore = new DisposableStore();
  private readonly menuStore = new DisposableStore();
  private readonly contextMenuStore = new DisposableStore();
  private overflowMenuEl: HTMLElement | null = null;
  private overflowButtonEl: HTMLButtonElement | null = null;
  private overflowBadgeEl: HTMLElement | null = null;
  private trailingControlEl: HTMLElement | null = null;
  private contextMenuEl: HTMLElement | null = null;
  private stackedSpines: HTMLElement[] = [];
  private resizeObserver: ResizeObserver | null = null;

  constructor(options: WorkspaceTabsOptions) {
    const containerEl = createDomElement("div", "workspace-tabs");
    super(options.id, containerEl);
    this.stacked = options.stacked ?? false;
    this.dimension = options.dimension ?? null;
    containerEl.classList.toggle("mod-stacked", this.stacked);

    this.headerEl = createDomElement(
      "div",
      "workspace-tab-header-container sat-type-compact",
    );
    this.headerEl.setAttribute("role", "tablist");
    this.headerEl.setAttribute("aria-label", "Open tabs");
    this.bodyEl = createDomElement("div", "workspace-tab-container");
    containerEl.append(this.headerEl, this.bodyEl);
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.stacked) {
          syncStackedGeometry(
            this.bodyEl,
            this.stackedSpines,
            this.leaves.map((l) => l.containerEl),
            this.currentTab,
          );
        } else {
          updateTabOverflowBadge(
            this.headerEl,
            this.overflowButtonEl,
            this.overflowBadgeEl,
            this.isInSidedock(),
          );
        }
      });
      this.resizeObserver.observe(this.headerEl);
      this.resizeObserver.observe(this.bodyEl);
    }
    this.scrollStore.addEventListener(this.bodyEl, "scroll", () => {
      if (this.stacked) {
        updateStackedCulling(
          this.bodyEl,
          this.stackedSpines,
          this.leaves.map((l) => l.containerEl),
          this.currentTab,
        );
      }
    });
  }

  get leaves(): WorkspaceLeaf[] {
    return this.children as WorkspaceLeaf[];
  }

  getActiveLeaf(): WorkspaceLeaf | null {
    return this.leaves[this.currentTab] ?? null;
  }

  /** Leaves the portal mounts (stacked panes window to ±1). */
  getMountedLeaves(): WorkspaceLeaf[] {
    if (!this.stacked) return [...this.leaves];
    return this.leaves.filter(
      (_leaf, index) => Math.abs(index - this.currentTab) <= 1,
    );
  }

  isMounted(leaf: WorkspaceLeaf): boolean {
    if (!this.stacked) return this.leaves.includes(leaf);
    const index = this.leaves.indexOf(leaf);
    return index !== -1 && Math.abs(index - this.currentTab) <= 1;
  }

  isSpineProxy(leaf: WorkspaceLeaf): boolean {
    if (!this.stacked) return false;
    const index = this.leaves.indexOf(leaf);
    return index !== -1 && Math.abs(index - this.currentTab) > 1;
  }

  setTrailingControl(el: HTMLElement | null): void {
    if (this.trailingControlEl && this.trailingControlEl !== el && this.trailingControlEl.parentElement === this.headerEl) {
      this.trailingControlEl.remove();
    }
    this.trailingControlEl = el;
    if (el && el.parentElement !== this.headerEl) {
      this.headerEl.append(el);
    }
  }

  setStacked(stacked: boolean): void {
    if (this.stacked === stacked) return;
    this.stacked = stacked;
    this.containerEl.classList.toggle("mod-stacked", stacked);
    this.syncChildrenDom();
    this.notifyLayoutChanged();
  }

  setCurrentTab(index: number, options: { notify?: boolean } = {}): void {
    const next = this.clampTab(index);
    const changed = next !== this.currentTab;
    this.currentTab = next;
    this.refreshHeader();
    this.refreshVisibility();
    if (this.stacked) {
      const panes = this.leaves.map((l) => l.containerEl);
      updateStackedSpineActive(this.stackedSpines, this.currentTab);
      syncStackedGeometry(this.bodyEl, this.stackedSpines, panes, this.currentTab);
      if (changed) {
        scrollStackedTabIntoView(this.bodyEl, this.stackedSpines, panes, this.currentTab, true);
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
    const hadLeaves = this.leaves.length > 0;
    const previousTab = this.currentTab;
    const at =
      index === undefined
        ? this.leaves.length
        : Math.min(Math.max(0, index), this.leaves.length);
    super.insertChild(child, index);
    if (hadLeaves && at <= previousTab && this.leaves.length > 1) {
      this.currentTab = Math.min(this.currentTab + 1, this.leaves.length - 1);
      this.refreshHeader(); this.refreshVisibility();
    }
  }

  override moveChild(child: WorkspaceItem, index?: number): void {
    const held = this.leaves[this.currentTab] ?? null;
    super.moveChild(child, index);
    const heldIndex = held ? this.leaves.indexOf(held) : -1;
    if (heldIndex !== -1) this.currentTab = heldIndex;
    this.refreshHeader(); this.refreshVisibility();
  }

  override removeChild(
    child: WorkspaceItem,
    options?: { notify?: boolean },
  ): void {
    const removedIndex = this.leaves.indexOf(child as WorkspaceLeaf);
    const previousTab = this.currentTab;
    const wasCurrent = removedIndex === previousTab;
    super.removeChild(child);
    if (this.leaves.length === 0) {
      this.currentTab = 0;
    } else if (wasCurrent) {
      this.currentTab = Math.min(previousTab, this.leaves.length - 1);
    } else if (removedIndex !== -1 && removedIndex < previousTab) {
      this.currentTab = previousTab - 1;
    } else {
      this.currentTab = Math.min(previousTab, this.leaves.length - 1);
    }
    this.refreshHeader();
    this.refreshVisibility();
    if (wasCurrent && options?.notify !== false) {
      this.onCurrentTabChange?.(this);
    }
  }

  override syncChildrenDom(): void {
    this.stackedStore.clear();
    this.stackedSpines = [];
    const panes = this.leaves.map((leaf) => leaf.containerEl);
    if (this.stacked) {
      const { spines, nodes } = buildStackedSpines({
        leaves: this.leaves,
        currentTab: this.currentTab,
        bodyEl: this.bodyEl,
        store: this.stackedStore,
        onSelect: (idx) => this.setCurrentTab(idx),
        onClose: (target) => this.requestCloseLeaf(target),
      });
      this.stackedSpines = spines;
      reconcileDomChildren(this.bodyEl, nodes);
      syncStackedGeometry(this.bodyEl, this.stackedSpines, panes, this.currentTab);
    } else {
      clearStackedStylesFromDOM(panes);
      reconcileDomChildren(this.bodyEl, panes);
    }
    this.refreshHeader();
    this.refreshVisibility();
  }

  override recomputeChildrenDimensions(): void {
    this.refreshVisibility();
    if (this.stacked) {
      syncStackedGeometry(
        this.bodyEl,
        this.stackedSpines,
        this.leaves.map((l) => l.containerEl),
        this.currentTab,
      );
    }
    for (const leaf of this.leaves) leaf.onResize();
  }

  refreshHeader(): void {
    const prevRects = !this.stacked ? captureTabRects(this.headerEl) : new Map<string, DOMRect>();
    this.headerStore.clear();
    this.headerEl.replaceChildren();
    this.overflowButtonEl = null;
    this.overflowBadgeEl = null;
    if (!this.stacked) {
      this.leaves.forEach((leaf, index) => {
        this.headerEl.append(this.createTabButton(leaf, index));
      });
      animateTabReflow(this.headerEl, prevRects);
    }
    if (this.leaves.length > 0) {
      if (!this.isInSidedock()) {
        this.headerEl.append(
          createHeaderNewTabButton(this.headerStore, () =>
            this.runPaneAction("new-tab"),
          ),
        );
      }
      const spacer = createDomElement(
        "div",
        "workspace-tab-header-spacer basalt-drag-region",
      );
      spacer.setAttribute("aria-hidden", "true");
      spacer.dataset.headerSlot = "spacer";
      this.headerEl.append(spacer);
    }
    if (this.leaves.length > 0) {
      const { button, badge } = createHeaderOverflowButton(
        this.headerStore,
        this.isOverflowMenuOpen(),
        () => {
          if (this.isOverflowMenuOpen()) this.closeOverflowMenu();
          else this.showOverflowMenu();
        },
      );
      this.overflowButtonEl = button;
      this.overflowBadgeEl = badge;
      this.headerEl.append(button);
      if (!this.stacked) {
        updateTabOverflowBadge(
          this.headerEl,
          this.overflowButtonEl,
          this.overflowBadgeEl,
          this.isInSidedock(),
        );
      }
    }
    if (this.trailingControlEl) {
      this.headerEl.append(this.trailingControlEl);
    }
    if (this.overflowMenuEl) {
      if (this.leaves.length === 0) {
        this.closeOverflowMenu();
      } else {
        this.containerEl.append(this.overflowMenuEl);
        this.syncOverflowMenu();
        positionMenuUnderButton(this.containerEl, this.overflowButtonEl, this.overflowMenuEl);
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
    this.syncOverflowMenu();
    if (!this.overflowMenuEl.isConnected) {
      this.containerEl.append(this.overflowMenuEl);
    }
    positionMenuUnderButton(this.containerEl, this.overflowButtonEl, this.overflowMenuEl);
    this.overflowButtonEl?.setAttribute("aria-expanded", "true");
    this.menuStore.clear();
    this.menuStore.addEventListener(document, "pointerdown", (event) => {
      const target = event.target as Node | null;
      if (target && this.overflowMenuEl?.contains(target)) return;
      if (target && this.overflowButtonEl?.contains(target as Node)) return;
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
    this.overflowButtonEl?.setAttribute("aria-expanded", "false");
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
    this.stackedStore.dispose();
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

  private createTabButton(leaf: WorkspaceLeaf, index: number): HTMLElement {
    return createHeaderTabItem({
      leaf,
      index,
      isActive: index === this.currentTab,
      isProxy: this.isSpineProxy(leaf),
      inDock: this.isInSidedock(),
      store: this.headerStore,
      onSelect: () => this.setCurrentTab(index),
      onClose: () => this.requestCloseLeaf(leaf),
      onContextMenu: (mouse) => {
        mouse.preventDefault();
        mouse.stopPropagation();
        this.closeOverflowMenu();
        this.contextMenuEl?.remove();
        this.contextMenuEl = openTabContextMenu({
          containerEl: this.containerEl,
          leaf,
          index,
          clientX: mouse.clientX,
          clientY: mouse.clientY,
          inSidedock: this.isInSidedock(),
          store: this.contextMenuStore,
          onCloseLeaf: (target) => this.requestCloseLeaf(target),
          onCloseOthers: (target) => {
            for (const item of this.leaves.filter((l) => l !== target && !l.pinned)) {
              this.requestCloseLeaf(item);
            }
          },
          onCloseToRight: (at) => {
            for (const item of this.leaves.slice(at + 1)) {
              if (!item.pinned) this.requestCloseLeaf(item);
            }
          },
          onSplit: (target, direction) => {
            this.activateLeaf(target);
            this.runPaneAction(direction);
          },
        });
      },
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
      headerEl: this.headerEl,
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
    const mounted = new Set(this.getMountedLeaves());
    this.leaves.forEach((leaf, index) => {
      const active = index === this.currentTab;
      leaf.containerEl.hidden = !mounted.has(leaf);
      leaf.containerEl.classList.toggle("mod-active", active);
    });
  }
}
