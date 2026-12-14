import { glyphSvg, type GlyphName } from "@workspace/ui/components/icons";
import { DisposableStore } from "@workspace/utils";
import { WorkspaceParent, reconcileDomChildren } from "./WorkspaceParent";
import { createDomElement, type WorkspaceItem } from "./WorkspaceItem";
import type { WorkspaceLeaf } from "./WorkspaceLeaf";
import type { SerializedWorkspaceTabs } from "../persistence/schema";

const VIEW_TYPE_GLYPHS: Record<string, GlyphName> = {
  "file-explorer": "folder",
  search: "search",
  bookmarks: "bookmark",
  "recent-files": "clock",
  backlinks: "link",
  "outgoing-links": "link",
  tags: "tag",
  assets: "photo",
  "daily-calendar": "calendar",
  calendar: "calendar",
  graph: "git-fork",
  markdown: "file-text",
  empty: "file-text",
  canvas: "layout-grid",
  drawing: "pencil",
  kanban: "kanban",
  base: "table",
  "editor-lens": "gauge",
};

function glyphForViewType(viewType: string): GlyphName {
  return VIEW_TYPE_GLYPHS[viewType] ?? "file-text";
}

export interface WorkspaceTabsOptions {
  id: string;
  stacked?: boolean;
  dimension?: number | null;
}

/** Pane-level actions offered alongside the tab list in the overflow menu. */
export type WorkspacePaneAction =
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
  private overflowMenuEl: HTMLElement | null = null;
  private overflowButtonEl: HTMLButtonElement | null = null;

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
    this.headerStore.clear();
    this.headerEl.replaceChildren();
    this.overflowButtonEl = null;
    this.leaves.forEach((leaf, index) => {
      this.headerEl.append(this.createTabButton(leaf, index));
    });
    if (this.leaves.length > 0) {
      this.overflowButtonEl = this.createOverflowButton();
      this.headerEl.append(this.overflowButtonEl);
    }
    if (this.overflowMenuEl) {
      if (this.leaves.length === 0) {
        this.closeOverflowMenu();
      } else {
        this.containerEl.append(this.overflowMenuEl);
        this.buildOverflowMenuItems(this.overflowMenuEl);
        this.positionOverflowMenu();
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
    this.buildOverflowMenuItems(this.overflowMenuEl);
    if (!this.overflowMenuEl.isConnected) {
      this.containerEl.append(this.overflowMenuEl);
    }
    this.positionOverflowMenu();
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
    this.headerStore.dispose();
    this.menuStore.dispose();
    this.closeOverflowMenu();
  }

  private clampTab(index: number): number {
    if (this.leaves.length === 0) return 0;
    return Math.min(Math.max(0, index), this.leaves.length - 1);
  }

  private createTabButton(leaf: WorkspaceLeaf, index: number): HTMLElement {
    const isActive = index === this.currentTab;
    const isProxy = this.isSpineProxy(leaf);
    const item = createDomElement(
      "span",
      [
        "workspace-tab-header-item",
        "sat-tab-shell",
        isActive ? "sat-tab-active" : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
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
    this.headerStore.addEventListener(closeButton, "click", (event) => {
      event.stopPropagation();
      this.requestCloseLeaf(leaf);
    });
    item.append(button, closeButton);
    return item;
  }

  private createOverflowButton(): HTMLButtonElement {
    const button = createDomElement(
      "button",
      "workspace-tab-overflow-button sat-type-compact",
    );
    button.innerHTML = glyphSvg("chevron-down", 14, 1.75);
    button.type = "button";
    button.setAttribute("aria-label", "Show all tabs");
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", String(this.isOverflowMenuOpen()));
    this.headerStore.addEventListener(button, "click", () => {
      if (this.isOverflowMenuOpen()) this.closeOverflowMenu();
      else this.showOverflowMenu();
    });
    return button;
  }

  private positionOverflowMenu(): void {
    const menu = this.overflowMenuEl;
    const button = this.overflowButtonEl;
    if (!menu || !button) return;
    const containerRect = this.containerEl.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    menu.style.top = `${Math.max(0, buttonRect.bottom - containerRect.top)}px`;
  }

  private runPaneAction(action: WorkspacePaneAction): void {
    if (this.onPaneAction) {
      this.onPaneAction(action, this);
      return;
    }
    if (action === "toggle-stacked") this.setStacked(!this.stacked);
  }

  private buildOverflowMenuItems(menu: HTMLElement): void {
    menu.replaceChildren();
    this.leaves.forEach((leaf, index) => {
      const item = createDomElement(
        "button",
        index === this.currentTab
          ? "workspace-tab-overflow-item mod-active sat-type-compact"
          : "workspace-tab-overflow-item sat-type-compact",
        leaf.getTitle(),
      );
      item.type = "button";
      item.setAttribute("role", "menuitem");
      item.setAttribute("aria-label", leaf.getTitle());
      item.dataset.leafId = leaf.id;
      item.addEventListener(
        "click",
        () => {
          this.closeOverflowMenu();
          this.setCurrentTab(index);
        },
        { once: true },
      );
      menu.append(item);
    });
    const separator = createDomElement(
      "div",
      "workspace-tab-overflow-separator",
    );
    separator.setAttribute("role", "separator");
    menu.append(separator);
    const paneActions: Array<{ action: WorkspacePaneAction; label: string }> = [
      { action: "split-right", label: "Split Right" },
      { action: "split-down", label: "Split Down" },
      { action: "toggle-stacked", label: "Toggle Stacked Tabs" },
      { action: "close-all-tabs", label: "Close All Tabs" },
    ];
    for (const { action, label } of paneActions) {
      const item = createDomElement(
        "button",
        action === "toggle-stacked" && this.stacked
          ? "workspace-tab-overflow-item mod-active sat-type-compact"
          : "workspace-tab-overflow-item sat-type-compact",
        label,
      );
      item.type = "button";
      item.setAttribute("role", "menuitem");
      item.dataset.paneAction = action;
      item.addEventListener(
        "click",
        () => {
          this.closeOverflowMenu();
          this.runPaneAction(action);
        },
        { once: true },
      );
      menu.append(item);
    }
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
