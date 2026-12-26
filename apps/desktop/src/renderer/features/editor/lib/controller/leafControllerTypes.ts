import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { ViewStateProvider } from "@workspace/app-api";
import type { KeybindingService } from "@workspace/keybindings/pure";
import type { IDisposable } from "@workspace/utils/pure";
import type { ViewTabInfo } from "@workspace/app-api";
import type { EditorViewServices } from "../../types";
import type { EditorHostHandle } from "../../components/Host";
import type { SaveStatus } from "../../types";
import type { EditorController } from "./controller";
import type { NoteIO } from "./types";

/** Minimal leaf visibility contract accepted by the leaf controller. */
export interface EditorLeafVisibilityLike {
  isVisible?(): boolean;
  onDidBecomeVisible?: (listener: () => void) => IDisposable | (() => void);
  onDidBecomeHidden?: (listener: () => void) => IDisposable | (() => void);
  onDidChangeVisibility?: (listener: () => void) => IDisposable | (() => void);
}

export interface MarkdownLeafControllerOptions {
  readonly leafId: string;
  readonly initialTab: ViewTabInfo;
  readonly services: EditorViewServices;
  readonly keybindingService: KeybindingService;
  readonly leaf?: EditorLeafVisibilityLike;
  /** Optional ViewHost provider registration seam; falls back to services.viewStates. */
  readonly registerViewStateProvider?: (
    provider: ViewStateProvider,
  ) => IDisposable;
  /** Optional factory overrides for targeted unit tests. */
  readonly createIO?: (callbacks: {
    setStatus: (status: string | null) => void;
    setSaveStatus: (status: SaveStatus) => void;
  }) => NoteIO;
  readonly createController?: (options: {
    leafId: string;
    io: NoteIO;
    services: EditorViewServices;
    keybindingService: KeybindingService;
    currentTab: ViewTabInfo;
    setContextMenuState: (state: unknown) => void;
    onStatus: (status: string | null) => void;
    onConflictChange: (conflict: boolean) => void;
    onTableCursorChange: (
      state: { inTable: boolean; row: number; col: number } | null,
    ) => void;
    onDocumentReady: (path: string) => void;
    onDocumentLoadError: (path: string) => void;
    isIndexing: () => boolean;
  }) => EditorController;
  readonly mountHost?: (options: {
    initialState: EditorState;
    onReady: (view: EditorView) => void;
    className: string;
  }) => EditorHostHandle;
}

export function computeLeafLoadState(
  path: string,
  loadedPath: string | null,
  failedPath: string | null,
): { loading: boolean; loadFailed: boolean } {
  if (path.startsWith("view://")) {
    return { loading: false, loadFailed: false };
  }
  const matchesLoaded = loadedPath === path;
  const matchesFailed = failedPath === path;
  return {
    loading: !matchesLoaded && !matchesFailed,
    loadFailed: !matchesLoaded && matchesFailed,
  };
}

export interface LeafShellDom {
  readonly element: HTMLDivElement;
  readonly loadingEl: HTMLDivElement;
  readonly scrollOuterEl: HTMLDivElement;
  readonly scrollInnerEl: HTMLDivElement;
}

export function createLeafShellDom(statusLineEl: HTMLElement): LeafShellDom {
  const element = document.createElement("div");
  element.setAttribute("data-basalt-markdown-leaf", "true");
  element.className = "flex h-full min-h-0 w-full flex-col";

  const loadingEl = document.createElement("div");
  loadingEl.className = "workspace-view-loading sat-type-compact";
  loadingEl.hidden = true;

  const scrollOuterEl = document.createElement("div");
  scrollOuterEl.className = "flex min-h-0 flex-1 w-full";

  const scrollInnerEl = document.createElement("div");
  scrollInnerEl.className =
    "relative flex min-h-0 flex-1 w-full flex-col basalt-slim-scroll";
  scrollOuterEl.append(scrollInnerEl);

  element.append(loadingEl, scrollOuterEl, statusLineEl);
  return { element, loadingEl, scrollOuterEl, scrollInnerEl };
}

export function bindLeafVisibility(
  leaf: EditorLeafVisibilityLike | undefined,
  onShow: () => void,
  onHide: () => void,
  add: (handle: IDisposable | (() => void) | undefined) => void,
): void {
  if (!leaf) return;
  if (leaf.onDidBecomeVisible) add(leaf.onDidBecomeVisible(onShow));
  else if (leaf.onDidChangeVisibility) {
    add(leaf.onDidChangeVisibility(() => (leaf.isVisible?.() ? onShow() : onHide())));
  }
  if (leaf.onDidBecomeHidden) add(leaf.onDidBecomeHidden(onHide));
}

/** View-state provider registration bound to the leaf's current tab. */
export class LeafViewStateBinding {
  private registration: IDisposable | null = null;
  private tabId: string | null = null;

  constructor(
    private readonly services: EditorViewServices,
    private readonly registerViewStateProvider:
      | ((provider: ViewStateProvider) => IDisposable)
      | undefined,
    private readonly capture: () => unknown,
  ) {}

  register(tabId: string): void {
    const provider: ViewStateProvider = {
      getViewState: () => this.capture(),
    };
    this.registration = this.registerViewStateProvider
      ? this.registerViewStateProvider(provider)
      : (this.services.viewStates?.register(tabId, provider) ?? null);
    this.tabId = tabId;
  }

  rebind(nextTabId: string, prevPath: string): void {
    if (this.registerViewStateProvider) return;
    if (this.tabId) {
      this.services.viewStates?.harvestToPath(this.tabId, prevPath);
    }
    this.registration?.dispose();
    this.registration = null;
    this.register(nextTabId);
  }

  dispose(prevPath: string): void {
    if (!this.registerViewStateProvider && this.tabId) {
      this.services.viewStates?.harvestToPath(this.tabId, prevPath);
    }
    this.registration?.dispose();
    this.registration = null;
    this.tabId = null;
  }
}
