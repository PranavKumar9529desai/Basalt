import { glyphSvg } from "@workspace/ui/components/icons";
import { DisposableStore } from "@workspace/utils";
import { WorkspaceParent, reconcileDomChildren } from "./WorkspaceParent";
import { createDomElement, type WorkspaceItem } from "./WorkspaceItem";
import type { WorkspaceLeaf } from "./WorkspaceLeaf";
import {
  animateTabReflow,
  buildOverflowMenuItems,
  captureTabRects,
  createHeaderNewTabButton,
  createHeaderOverflowButton,
  glyphForViewType,
  openTabContextMenu,
  positionMenuUnderButton,
  updateTabOverflowBadge,
} from "./tabMenus";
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
  private readonly menuStore = new DisposableStore();
  private readonly contextMenuStore = new DisposableStore();
  private overflowMenuEl: HTMLElement | null = null;
  private overflowButtonEl: HTMLButtonElement | null = null;
  private overflowBadgeEl: HTMLElement | null = null;
  private trailingControlEl: HTMLElement | null = null;
  private contextMenuEl: HTMLElement | null = null;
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
        if (!this.stacked) {
          updateTabOverflowBadge(
            this.headerEl,
            this.overflowButtonEl,
            this.overflowBadgeEl,
            this.isInSidedock(),
          );
        }
      });
      this.resizeObserver.observe(this.headerEl);
    }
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
    if (el && !this.stacked && el.parentElement !== this.headerEl) {
      this.headerEl.append(el);
    }
  }

  setStacked(stacked: boolean): void {
    if (this.stacked === stacked) return;
    this.stacked = stacked;
    this.containerEl.classList.toggle("mod-stacked", stacked);
    this.refreshHeader();
    this.refreshVisibility();
    this.notifyLayoutChanged();
  }

  setCurrentTab(index: number, options: { notify?: boolean } = {}): void {
    const next = this.clampTab(index);
    const changed = next !== this.currentTab;
    this.currentTab = next;
    this.refreshHeader();
    this.refreshVisibility();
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
      this.currentTab = Math.min(
        this.currentTab + 1,
        this.leaves.length - 1,
      );
      this.refreshHeader();
      this.refreshVisibility();
    }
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
    reconcileDomChildren(
      this.bodyEl,
      this.leaves.map((leaf) => leaf.containerEl),
    );
    this.refreshHeader();
    this.refreshVisibility();
  }

  override recomputeChildrenDimensions(): void {
    this.refreshVisibility();
    for (const leaf of this.leaves) leaf.onResize();
  }

  refreshHeader(): void {
    const prevRects = !this.stacked ? captureTabRects(this.headerEl) : new Map<string, DOMRect>();
    this.headerStore.clear();
    this.headerEl.replaceChildren();
    this.overflowButtonEl = null;
    this.overflowBadgeEl = null;
    this.leaves.forEach((leaf, index) => {
      this.headerEl.append(this.createTabButton(leaf, index));
    });
    if (!this.stacked) animateTabReflow(this.headerEl, prevRects);
    if (this.leaves.length > 0 && !this.stacked) {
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
    if (this.trailingControlEl && !this.stacked) {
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
    this.menuStore.dispose();
    this.contextMenuStore.dispose();
    this.contextMenuEl?.remove();
    this.closeOverflowMenu();
  }

  private clampTab(index: number): number {
    if (this.leaves.length === 0) return 0;
    return Math.min(Math.max(0, index), this.leaves.length - 1);
  }

  private createTabButton(leaf: WorkspaceLeaf, index: number): HTMLElement {
    const isActive = index === this.currentTab;
    const isProxy = this.isSpineProxy(leaf);
    const inDock = this.isInSidedock();
    const item = createDomElement(
      "span",
      [
        "workspace-tab-header-item",
        !inDock ? "sat-tab-shell" : "",
        !inDock && isActive ? "sat-tab-active" : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
    item.dataset.leafId = leaf.id;
    const button = createDomElement(
      "button",
      [
        "workspace-tab-header",
        isActive ? "mod-active" : "",
        isProxy ? "mod-spine-proxy" : "",
        leaf.pinned ? "mod-pinned" : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
    button.type = "button";
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(isActive));
    button.setAttribute("aria-label", leaf.getTitle());
    button.dataset.leafId = leaf.id;
    if (isProxy) button.dataset.spineProxy = "true";

    const glyph = createDomElement("span", "workspace-tab-header-glyph");
    glyph.innerHTML = glyphSvg(glyphForViewType(leaf.viewType), 15, 1.75);
    glyph.setAttribute("aria-hidden", "true");
    const title = createDomElement(
      "span",
      "workspace-tab-header-title",
      leaf.getTitle(),
    );
    if (leaf.pinned) {
      const pin = createDomElement("span", "workspace-tab-pin-mark");
      pin.innerHTML = glyphSvg("pin", 12, 1.75);
      pin.setAttribute("aria-hidden", "true");
      button.append(glyph, title, pin);
    } else {
      button.append(glyph, title);
    }
    leaf.tabHeaderEl = button;

    const closeButton = createDomElement(
      "button",
      "workspace-tab-header-close sat-tab-close sat-type-compact",
    );
    closeButton.innerHTML = glyphSvg("x", 14, 1.75);
    closeButton.type = "button";
    closeButton.setAttribute("aria-label", `Close ${leaf.getTitle()}`);
    closeButton.dataset.leafId = leaf.id;

    this.headerStore.addEventListener(button, "click", () => {
      this.setCurrentTab(index);
    });
    this.headerStore.addEventListener(button, "contextmenu", (event) => {
      const mouse = event as MouseEvent;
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
          for (const candidate of this.leaves.filter(
            (item) => item !== target && !item.pinned,
          )) {
            this.requestCloseLeaf(candidate);
          }
        },
        onCloseToRight: (at) => {
          for (const candidate of this.leaves.slice(at + 1)) {
            if (!candidate.pinned) this.requestCloseLeaf(candidate);
          }
        },
        onSplit: (target, direction) => {
          this.activateLeaf(target);
          this.runPaneAction(direction);
        },
      });
    });
    this.headerStore.addEventListener(closeButton, "click", (event) => {
      event.stopPropagation();
      this.requestCloseLeaf(leaf);
    });
    item.append(button, closeButton);
    return item;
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
