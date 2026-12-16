import {
  GLYPHS,
  OBSIDIAN_GLYPH_MARKUP,
  glyphSvg,
  obsidianIconSvg,
  type GlyphName,
  type ObsidianGlyphName,
} from "@workspace/ui/components/icons";
import { Emitter, basenameWithoutMd, type Event } from "@workspace/utils";
import { LeafHistory } from "./LeafHistory";
import {
  WorkspaceItem,
  cloneStateRecord,
  createDomElement,
  type SerializedWorkspaceItem,
} from "./WorkspaceItem";
import type { SerializedWorkspaceLeaf } from "../persistence/schema";

export type TabGlyphName = GlyphName | ObsidianGlyphName;

const DEFAULT_TAB_GLYPH: TabGlyphName = "file-text";

/** Back/forward entries retained per leaf; only this window is persisted. */
export const LEAF_HISTORY_LIMIT = 20;

/** The bounded window around `index` kept in memory and on disk. */
export function leafHistoryWindow<T>(
  entries: readonly T[],
  index: number,
): { entries: T[]; index: number } {
  const list = [...entries];
  const safeIndex = Number.isFinite(index) && index >= 0 ? Math.min(Math.floor(index), list.length - 1) : list.length - 1;
  if (list.length <= LEAF_HISTORY_LIMIT) return { entries: list, index: safeIndex };
  const current = safeIndex;
  const start = Math.min(
    Math.max(current - Math.floor(LEAF_HISTORY_LIMIT / 2), 0),
    list.length - LEAF_HISTORY_LIMIT,
  );
  return {
    entries: list.slice(start, start + LEAF_HISTORY_LIMIT),
    index: current - start,
  };
}

function resolveGlyph(name: string | undefined): TabGlyphName {
  if (name && name in OBSIDIAN_GLYPH_MARKUP) return name as ObsidianGlyphName;
  if (name && name in GLYPHS) return name as GlyphName;
  return DEFAULT_TAB_GLYPH;
}

export function renderTabGlyphSvg(
  glyph: TabGlyphName,
  size: number,
  strokeWidth = 1.75,
): string {
  return glyph in OBSIDIAN_GLYPH_MARKUP
    ? obsidianIconSvg(glyph as ObsidianGlyphName, size, strokeWidth)
    : glyphSvg(glyph as GlyphName, size, strokeWidth);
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

interface TabsParentLike {
  currentTab?: unknown;
  children?: readonly WorkspaceItem[];
}

/**
 * One open view (note, dock tool, graph, …). The leaf owns its DOM shell —
 * `.view-header` plus `.view-content` (`contentEl`) — while the React view
 * itself is portalled into `contentEl` by `LeafPortalHost`, so reparenting
 * this element between panes keeps the React view mounted (ADR-0139 §2.2).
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
  readonly history = new LeafHistory<Record<string, unknown>>();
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

  private explicitTitle: string | null;
  private getIconResolver: (viewType: string) => string | undefined;
  private getTitleResolver: (viewType: string) => string | undefined;
  private tabGlyph: TabGlyphName | null = null;
  private readonly changeEmitter = new Emitter<void>();
  private _stateVersion = 0;
  private suppressHistoryVersion = false;
  private historySubscription: { dispose(): void } | null = null;

  readonly onDidChange: Event<void> = this.changeEmitter.event;

  get stateVersion(): number {
    return this._stateVersion;
  }

  constructor(options: WorkspaceLeafOptions) {
    const containerEl = createDomElement("div", "workspace-leaf");
    super(options.id, containerEl);
    this.viewType = options.viewType;
    this.state = cloneStateRecord(options.state ?? {});
    this.pinned = options.pinned ?? false;
    this.explicitTitle = options.title ?? null;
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
    closeButton.innerHTML = glyphSvg("x", 14, 1.75);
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
    this.tabPinEl.innerHTML = glyphSvg("pin", 12, 1.75);
    this.tabPinEl.setAttribute("aria-hidden", "true");
    this.tabStatusEl.append(this.tabPinEl);
    this.tabCloseEl = createDomElement(
      "button",
      "workspace-tab-header-inner-close-button sat-type-compact",
    );
    this.tabCloseEl.type = "button";
    this.tabCloseEl.innerHTML = glyphSvg("x", 14, 1.75);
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
    this.history.seed(cloneStateRecord(this.state));
    this.historySubscription = this.history.onDidChange(() => {
      if (this.suppressHistoryVersion) return;
      this._stateVersion += 1;
      this.changeEmitter.fire();
    });
    this.updateTabHeader();
  }

  getTitle(): string {
    if (this.explicitTitle) return this.explicitTitle;
    const fromState = this.state.title;
    if (typeof fromState === "string" && fromState.length > 0) return fromState;
    const path = this.state.path;
    if (
      typeof path === "string" &&
      path.length > 0 &&
      !path.startsWith("view://")
    ) {
      return basenameWithoutMd(path);
    }
    if (this.viewType === "empty") return "New tab";
    const registered = this.getTitleResolver(this.viewType);
    if (registered) return registered;
    return this.viewType;
  }

  getIcon(): TabGlyphName {
    return resolveGlyph(this.getIconResolver(this.viewType));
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
    this._stateVersion += 1;
    this.explicitTitle = title;
    this.updateTabHeader();
    this.changeEmitter.fire();
  }

  getState(): SerializedWorkspaceLeaf["state"] {
    return { type: this.viewType, state: cloneStateRecord(this.state) };
  }

  getViewState(): SerializedWorkspaceLeaf["state"] {
    return this.getState();
  }

  setViewState(
    next: { type?: string; state?: Record<string, unknown> },
    options: SetViewStateOptions = {},
  ): void {
    this._stateVersion += 1;
    if (next.type !== undefined) this.viewType = next.type;
    if (next.state !== undefined) this.state = cloneStateRecord(next.state);
    if (options.pushHistory !== false) {
      this.suppressHistoryVersion = true;
      try {
        this.history.push(cloneStateRecord(this.state));
        if (this.history.length > LEAF_HISTORY_LIMIT) {
          const snapshot = this.history.serialize();
          this.history.restore(
            leafHistoryWindow(snapshot.entries, snapshot.index),
          );
        }
      } finally {
        this.suppressHistoryVersion = false;
      }
    }
    this.updateTabHeader();
    this.changeEmitter.fire();
    this.notifyLayoutChanged();
  }

  setPinned(pinned: boolean): void {
    if (this.pinned === pinned) return;
    this._stateVersion += 1;
    this.pinned = pinned;
    this.updateTabHeader();
    this.changeEmitter.fire();
    this.notifyLayoutChanged();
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
      this.tabIconEl.innerHTML = renderTabGlyphSvg(glyph, 15, 1.75);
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
      const snap = leafHistoryWindow(snapshot.entries, snapshot.index);
      viewState.state = {
        ...viewState.state,
        history: snap.entries,
        historyIndex: snap.index,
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
    this.historySubscription?.dispose();
    this.historySubscription = null;
    this.history.dispose();
    this.changeEmitter.dispose();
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

/**
 * Targeted scroll preservation for drag-move reparenting. Captures only the
 * containers that scroll inside a leaf, so a move is O(scroll containers), not
 * O(descendants).
 */

export interface ScrollOffset {
  top: number;
  left: number;
}

/** Scroll offsets keyed by element identity, so they follow a live DOM move. */
export type ScrollSnapshot = WeakMap<HTMLElement, ScrollOffset>;

const SCROLL_CONTAINER_SELECTOR =
  ".view-content, .cm-scroller, [data-scroll-preserve]";

function collectScrollRoots(root: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [root];
  root
    .querySelectorAll<HTMLElement>(SCROLL_CONTAINER_SELECTOR)
    .forEach((node) => out.push(node));
  return out;
}

/** True when an element can actually scroll on at least one axis. */
export function isScrollableElement(el: HTMLElement): boolean {
  return (
    el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth
  );
}

/**
 * Snapshot the scroll offsets of the root plus the containers that scroll
 * inside a leaf: `.view-content` panes, CodeMirror scrollers, and elements
 * opting in with `data-scroll-preserve`.
 */
export function snapshotScrollOffsets(root: HTMLElement): ScrollSnapshot {
  const snapshot: ScrollSnapshot = new WeakMap();
  for (const el of collectScrollRoots(root)) {
    snapshot.set(el, { top: el.scrollTop, left: el.scrollLeft });
  }
  return snapshot;
}

export function restoreScrollOffsets(
  root: HTMLElement,
  snapshot: ScrollSnapshot,
): void {
  for (const el of collectScrollRoots(root)) {
    const offset = snapshot.get(el);
    if (!offset) continue;
    if (el.scrollTop !== offset.top) el.scrollTop = offset.top;
    if (el.scrollLeft !== offset.left) el.scrollLeft = offset.left;
  }
}

/** Run `fn` (typically `appendChild` moves) with scroll restored afterwards. */
export function withScrollPreservation<T>(root: HTMLElement, fn: () => T): T {
  const snapshot = snapshotScrollOffsets(root);
  const result = fn();
  restoreScrollOffsets(root, snapshot);
  return result;
}
