import {
  createIconSvg,
  resolveIconName,
  type IconName,
} from "@workspace/ui/components/icons";
import {
  Emitter,
  basenameWithoutMd,
  isFolderUri,
  label,
  type Event,
  type PathMove,
} from "@workspace/utils";
import { LeafHistory } from "./LeafHistory";
import { historyEntryFromState } from "./LeafNavigation";
import {
  navigateLeaf,
  navigateLeafHistory,
  pruneLeafHistory,
  repointLeafPaths,
  setLeafViewState,
} from "./leafNavigationOps";
import {
  WorkspaceItem,
  cloneStateRecord,
  createDomElement,
  type SerializedWorkspaceItem,
} from "./WorkspaceItem";
import type { SerializedWorkspaceLeaf } from "../persistence/schema";

const DEFAULT_TAB_GLYPH: IconName = "file-text";

function setIconElement(
  el: Element,
  name: IconName,
  size: number,
  stroke: number,
): void {
  el.replaceChildren(
    createIconSvg(name, { size, stroke }) ?? document.createDocumentFragment(),
  );
}

export interface WorkspaceLeafOptions {
  id: string;
  viewType: string;
  state?: Record<string, unknown>;
  pinned?: boolean;
  title?: string;
  /** Resolve a registered view glyph name for `viewType`. */
  getIcon?: (viewType: string) => string | undefined;
  /** Resolve a registered view title for `viewType`. */
  getTitle?: (viewType: string) => string | undefined;
}

export interface SetViewStateOptions {
  pushHistory?: boolean;
}

export interface NavigationTarget {
  viewType: string;
  state: Record<string, unknown>;
}

interface TabsParentLike {
  currentTab?: unknown;
  children?: readonly WorkspaceItem[];
}

/**
 * One open view (note, dock tool, graph, …). The leaf owns its DOM shell —
 * `.view-header` plus `.view-content` (`contentEl`) — and native `BasaltView`
 * instances mount directly on its stable `contentEl` via `ViewHost`, so
 * reparenting this element between panes keeps the view mounted
 * (ADR-0139 §2.2, ADR-0149/0151).
 *
 * It also owns `tabHeaderEl` for its whole lifetime: the header is built once
 * and every title/icon/pin/active change mutates its children in place, so a
 * tab strip keeps one node identity and its delegated listeners.
 */
export class WorkspaceLeaf extends WorkspaceItem {
  readonly kind = "leaf" as const;
  viewType: string;
  state: Record<string, unknown>;
  pinned: boolean;
  readonly history = new LeafHistory();
  /** Re-entrancy guard against overlapping view operations. */
  working = false;
  /** Set by the owning tabs/workspace: handle a close affordance click. */
  onCloseRequest: ((leaf: WorkspaceLeaf) => void) | null = null;

  readonly contentEl: HTMLElement;
  readonly viewHeaderEl: HTMLElement;
  /** Leaf-owned tab strip node; moves between header and stacked body. */
  readonly tabHeaderEl: HTMLDivElement;
  private readonly viewTitleEl: HTMLElement;
  private readonly tabInnerEl: HTMLElement;
  private readonly tabIconEl: HTMLElement;
  private readonly tabTitleEl: HTMLElement;
  private readonly tabStatusEl: HTMLElement;
  private readonly tabPinEl: HTMLElement;
  private readonly tabCloseEl: HTMLButtonElement;

  private getIconResolver: (viewType: string) => string | undefined;
  private getTitleResolver: (viewType: string) => string | undefined;
  private tabGlyph: IconName | null = null;
  private readonly stateEmitter = new Emitter<void>();
  private readonly visibilityEmitter = new Emitter<void>();
  private readonly becameVisibleEmitter = new Emitter<void>();
  private readonly becameHiddenEmitter = new Emitter<void>();
  private _stateVersion = 0;
  private _navigationVersion = 0;
  private visible = false;

  readonly onDidChangeState: Event<void> = this.stateEmitter.event;
  readonly onDidChangeVisibility: Event<void> = this.visibilityEmitter.event;
  readonly onDidBecomeVisible: Event<void> = this.becameVisibleEmitter.event;
  readonly onDidBecomeHidden: Event<void> = this.becameHiddenEmitter.event;

  get stateVersion(): number {
    return this._stateVersion;
  }

  /** Bumps on every synchronous navigation so async opens can fence stale work. */
  get navigationVersion(): number {
    return this._navigationVersion;
  }

  constructor(options: WorkspaceLeafOptions) {
    const containerEl = createDomElement("div", "workspace-leaf");
    super(options.id, containerEl);
    this.viewType = options.viewType;
    this.state = cloneStateRecord(options.state ?? {});
    if (options.title) this.state.title = options.title;
    this.pinned = options.pinned ?? false;
    this.getIconResolver = options.getIcon ?? (() => undefined);
    this.getTitleResolver = options.getTitle ?? (() => undefined);
    containerEl.dataset.leafId = options.id;
    containerEl.dataset.viewType = options.viewType;
    containerEl.tabIndex = -1;

    this.viewHeaderEl = createDomElement("div", "view-header");
    const fallbackEl = createDomElement("div", "view-header-fallback");
    this.viewTitleEl = createDomElement(
      "span",
      "view-header-title sat-type-compact",
    );
    const closeButton = createDomElement(
      "button",
      "view-header-close-button sat-type-compact",
    );
    setIconElement(closeButton, "x", 14, 1.75);
    closeButton.type = "button";
    closeButton.setAttribute("aria-label", "Close view");
    closeButton.addEventListener("click", () => this.requestClose());
    fallbackEl.append(this.viewTitleEl, closeButton);
    this.viewHeaderEl.append(fallbackEl);

    this.tabHeaderEl = createDomElement(
      "div",
      "workspace-tab-header tappable",
    );
    this.tabHeaderEl.dataset.leafId = options.id;
    this.tabHeaderEl.dataset.type = options.viewType;
    this.tabHeaderEl.setAttribute("role", "tab");
    this.tabHeaderEl.tabIndex = -1;
    this.tabInnerEl = createDomElement("div", "workspace-tab-header-inner");
    this.tabIconEl = createDomElement(
      "span",
      "workspace-tab-header-inner-icon",
    );
    this.tabIconEl.setAttribute("aria-hidden", "true");
    this.tabTitleEl = createDomElement(
      "span",
      "workspace-tab-header-inner-title sat-type-body",
    );
    this.tabStatusEl = createDomElement(
      "span",
      "workspace-tab-header-status-container",
    );
    this.tabPinEl = createDomElement("span", "workspace-tab-pin-mark");
    setIconElement(this.tabPinEl, "pin", 12, 1.75);
    this.tabPinEl.setAttribute("aria-hidden", "true");
    this.tabStatusEl.append(this.tabPinEl);
    this.tabCloseEl = createDomElement(
      "button",
      "workspace-tab-header-inner-close-button sat-type-compact",
    );
    this.tabCloseEl.type = "button";
    setIconElement(this.tabCloseEl, "x", 14, 1.75);
    this.tabCloseEl.addEventListener("click", (event) => {
      event.stopPropagation();
      this.requestClose();
    });
    this.tabInnerEl.append(
      this.tabIconEl,
      this.tabTitleEl,
      this.tabStatusEl,
      this.tabCloseEl,
    );
    this.tabHeaderEl.append(this.tabInnerEl);

    this.contentEl = createDomElement("div", "view-content");
    containerEl.append(this.viewHeaderEl, this.contentEl);
    this.history.seed(historyEntryFromState(this.viewType, this.state));
    this.updateTabHeader();
  }

  getTitle(): string {
    const fromState = this.state.title;
    if (typeof fromState === "string" && fromState.length > 0) return fromState;
    const path = this.state.path;
    if (
      typeof path === "string" &&
      path.length > 0 &&
      !path.startsWith("view://")
    ) {
      return isFolderUri(path) ? label(path) : basenameWithoutMd(path);
    }
    if (this.viewType === "empty") return "New tab";
    const registered = this.getTitleResolver(this.viewType);
    if (registered) return registered;
    return this.viewType;
  }

  getIcon(): IconName {
    return resolveIconName(this.getIconResolver(this.viewType)) ?? DEFAULT_TAB_GLYPH;
  }

  /** Wire registry-backed glyph/title lookups; updates the header in place. */
  setViewResolvers(
    getIcon: (viewType: string) => string | undefined,
    getTitle: (viewType: string) => string | undefined,
  ): void {
    this.getIconResolver = getIcon;
    this.getTitleResolver = getTitle;
    this.updateTabHeader();
  }

  setTitle(title: string): void {
    this.state = { ...this.state, title };
    this.history.replaceCurrent(historyEntryFromState(this.viewType, this.state));
    this._stateVersion += 1;
    this.updateTabHeader();
    this.stateEmitter.fire();
  }

  getState(): SerializedWorkspaceLeaf["state"] {
    return { type: this.viewType, state: cloneStateRecord(this.state) };
  }

  getViewState(): SerializedWorkspaceLeaf["state"] {
    return this.getState();
  }

  /**
   * Open a new view state on this leaf and record it as a history stop.
   * Transient fields (line, subpath, rename/focus flags) stay on the live
   * state only; only the persistent fields travel into history.
   */
  navigate(target: NavigationTarget): void {
    navigateLeaf(this, target);
  }

  setViewState(
    next: { type?: string; state?: Record<string, unknown> },
    options: SetViewStateOptions = {},
  ): void {
    setLeafViewState(this, next, options);
  }

  canGoBack(): boolean {
    return this.history.canGoBack();
  }

  canGoForward(): boolean {
    return this.history.canGoForward();
  }

  getHistorySnapshot() {
    return this.history.serialize();
  }

  goBack(): boolean {
    return navigateLeafHistory(this, this.history.index - 1);
  }

  goForward(): boolean {
    return navigateLeafHistory(this, this.history.index + 1);
  }

  goToHistory(index: number): boolean {
    return navigateLeafHistory(this, index);
  }

  /** Repoint this leaf's path and every history stop after a disk move. */
  repointPaths(moves: readonly PathMove[]): boolean {
    return repointLeafPaths(this, moves);
  }

  /** Drop dead paths from this leaf's history after a delete/rename. */
  pruneHistory(deletedPaths: readonly string[]): boolean {
    return pruneLeafHistory(this, deletedPaths);
  }

  applyNavigationState(
    viewType: string,
    state: Record<string, unknown>,
    navigation: boolean,
  ): void {
    this.viewType = viewType;
    this.state = state;
    if (navigation) this._navigationVersion += 1;
    this.commitStateChange();
  }

  commitStateChange(): void {
    this._stateVersion += 1;
    this.updateTabHeader();
    this.stateEmitter.fire();
  }

  setPinned(pinned: boolean): void {
    if (this.pinned === pinned) return;
    this._stateVersion += 1;
    this.pinned = pinned;
    this.updateTabHeader();
    this.stateEmitter.fire();
  }

  togglePinned(): boolean {
    this.setPinned(!this.pinned);
    return this.pinned;
  }

  /** Re-render the leaf-owned tab header in place. */
  updateTabHeader(): void {
    const title = this.getTitle();
    this.tabHeaderEl.dataset.type = this.viewType;
    this.tabHeaderEl.classList.toggle("mod-pinned", this.pinned);
    this.tabHeaderEl.setAttribute("aria-label", title);
    if (this.tabTitleEl.textContent !== title) {
      this.tabTitleEl.textContent = title;
    }
    const glyph = this.getIcon();
    if (glyph !== this.tabGlyph) {
      this.tabGlyph = glyph;
      setIconElement(this.tabIconEl, glyph, 15, 1.75);
    }
    this.tabPinEl.hidden = !this.pinned;
    this.tabStatusEl.hidden = !this.pinned;
    this.tabCloseEl.hidden = this.pinned;
    this.tabCloseEl.setAttribute("aria-label", `Close ${title}`);
    this.syncTitle();
  }

  /** Run `fn` unless an operation is already in flight on this leaf. */
  runExclusive<T>(fn: () => T): T | undefined {
    if (this.working) return undefined;
    this.working = true;
    try {
      return fn();
    } finally {
      this.working = false;
    }
  }

  beginWork(): boolean {
    if (this.working) return false;
    this.working = true;
    return true;
  }

  endWork(): void {
    this.working = false;
  }

  isVisible(): boolean {
    if (this.containerEl.hidden) return false;
    let ancestor = this.parent;
    while (ancestor) {
      const classes = ancestor.containerEl.classList;
      if (classes.contains("mod-sidedock") && classes.contains("mod-collapsed")) {
        return false;
      }
      ancestor = ancestor.parent;
    }
    const parent = this.parent as TabsParentLike | null;
    if (
      parent &&
      typeof parent.currentTab === "number" &&
      Array.isArray(parent.children)
    ) {
      return parent.children[parent.currentTab] === this;
    }
    return true;
  }

  refreshVisibility(): boolean {
    const next = this.isVisible();
    if (next === this.visible) return next;
    this.visible = next;
    this.visibilityEmitter.fire();
    if (next) this.becameVisibleEmitter.fire();
    else this.becameHiddenEmitter.fire();
    return next;
  }

  isInSidedock(): boolean {
    let ancestor = this.parent;
    while (ancestor) {
      if (ancestor.containerEl.classList.contains("mod-sidedock")) return true;
      ancestor = ancestor.parent;
    }
    return false;
  }

  focus(): void {
    try {
      this.containerEl.focus({ preventScroll: true });
    } catch {
      this.containerEl.focus();
    }
  }

  override serialize(): SerializedWorkspaceItem {
    const viewState = this.getState();
    if (this.history.length > 1) {
      const snapshot = this.history.serialize();
      viewState.state = {
        ...viewState.state,
        history: snapshot.entries,
        historyIndex: snapshot.index,
      };
    }
    const leaf: SerializedWorkspaceLeaf = {
      id: this.id,
      type: "leaf",
      state: viewState,
    };
    if (this.pinned) leaf.pinned = true;
    return leaf;
  }

  override detach(): void {
    this.parent?.removeChild(this);
  }

  dispose(): void {
    this.visible = false;
    this.visibilityEmitter.dispose();
    this.becameVisibleEmitter.dispose();
    this.becameHiddenEmitter.dispose();
    this.stateEmitter.dispose();
    this.tabHeaderEl.remove();
    this.onCloseRequest = null;
  }

  private requestClose(): void {
    if (this.onCloseRequest) this.onCloseRequest(this);
    else this.detach();
  }

  private syncTitle(): void {
    if (this.viewTitleEl.textContent !== this.getTitle()) {
      this.viewTitleEl.textContent = this.getTitle();
    }
    this.containerEl.dataset.viewType = this.viewType;
    const path = this.state.path;
    if (typeof path === "string" && path.length > 0) {
      this.containerEl.dataset.path = path;
    } else {
      delete this.containerEl.dataset.path;
    }
  }
}
