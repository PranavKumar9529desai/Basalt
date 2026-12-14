import { glyphSvg } from "@workspace/ui/components/icons";
import { Emitter, basenameWithoutMd, type Event } from "@workspace/utils";
import { LeafHistory } from "./LeafHistory";
import {
  WorkspaceItem,
  cloneStateRecord,
  createDomElement,
  type SerializedWorkspaceItem,
} from "./WorkspaceItem";
import type { SerializedWorkspaceLeaf } from "../persistence/schema";

export interface WorkspaceLeafOptions {
  id: string;
  viewType: string;
  state?: Record<string, unknown>;
  pinned?: boolean;
  title?: string;
}

export interface SetViewStateOptions {
  pushHistory?: boolean;
}

interface TabsParentLike {
  currentTab?: unknown;
  children?: readonly WorkspaceItem[];
  refreshHeader?: () => void;
}

/**
 * One open view (note, dock tool, graph, …). The leaf owns its DOM shell —
 * `.view-header` plus `.view-content` (`contentEl`) — while the React view
 * itself is portalled into `contentEl` by `LeafPortalHost`, so reparenting
 * this element between panes keeps the React view mounted (ADR-0139 §2.2).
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
  private readonly viewTitleEl: HTMLElement;
  tabHeaderEl: HTMLButtonElement | null = null;

  private explicitTitle: string | null;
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
    closeButton.addEventListener("click", () => {
      if (this.onCloseRequest) this.onCloseRequest(this);
      else this.detach();
    });
    fallbackEl.append(this.viewTitleEl, closeButton);
    this.viewHeaderEl.append(fallbackEl);

    this.contentEl = createDomElement("div", "view-content");
    containerEl.append(this.viewHeaderEl, this.contentEl);
    this.history.seed(cloneStateRecord(this.state));
    this.historySubscription = this.history.onDidChange(() => {
      if (this.suppressHistoryVersion) return;
      this._stateVersion += 1;
      this.changeEmitter.fire();
    });
    this.syncTitle();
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
    return this.viewType;
  }

  setTitle(title: string): void {
    this._stateVersion += 1;
    this.explicitTitle = title;
    this.syncTitle();
    this.refreshTabsHeader();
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
      } finally {
        this.suppressHistoryVersion = false;
      }
    }
    this.syncTitle();
    this.refreshTabsHeader();
    this.changeEmitter.fire();
    this.notifyLayoutChanged();
  }

  setPinned(pinned: boolean): void {
    if (this.pinned === pinned) return;
    this._stateVersion += 1;
    this.pinned = pinned;
    this.refreshTabsHeader();
    this.changeEmitter.fire();
    this.notifyLayoutChanged();
  }

  togglePinned(): boolean {
    this.setPinned(!this.pinned);
    return this.pinned;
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
      const snap = this.history.serialize();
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
    this.onCloseRequest = null;
  }

  private syncTitle(): void {
    this.viewTitleEl.textContent = this.getTitle();
    this.containerEl.dataset.viewType = this.viewType;
    const path = this.state.path;
    if (typeof path === "string" && path.length > 0) {
      this.containerEl.dataset.path = path;
    } else {
      delete this.containerEl.dataset.path;
    }
  }

  private refreshTabsHeader(): void {
    const parent = this.parent as TabsParentLike | null;
    if (parent && typeof parent.refreshHeader === "function") {
      parent.refreshHeader();
    }
  }
}
