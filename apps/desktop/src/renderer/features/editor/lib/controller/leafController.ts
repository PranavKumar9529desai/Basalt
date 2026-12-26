import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  MERMAID_APPEARANCE_EVENT,
  attachScrollHeader,
  requestPreviewRebuild,
} from "@workspace/editor";
import { afterPaint } from "@workspace/ui/lib/afterPaint";
import { DisposableStore, type IDisposable } from "@workspace/utils/pure";
import type { ViewTabInfo } from "@workspace/app-api";
import type { EditorViewServices } from "../../types";
import {
  mountConflictBanner,
  type ConflictBannerHandle,
} from "../../components/ConflictBanner";
import { mountEditorHost, type EditorHostHandle } from "../../components/Host";
import {
  mountStatusLine,
  type StatusLineHandle,
} from "../../components/StatusLine";
import type { SaveStatus } from "../../types";
import { createNoteIO } from "../noteIO";
import { getEditorControllerRegistry } from "../registry";
import { EditorController } from "./controller";
import {
  createLeafContextMenuHost,
  type LeafContextMenuHost,
} from "./leafContextMenu";
import { LeafExternalSync, mergePendingBatches } from "./leafExternalSync";
import {
  bindLeafVisibility,
  computeLeafLoadState,
  createLeafShellDom,
  LeafViewStateBinding,
  type EditorLeafVisibilityLike,
  type MarkdownLeafControllerOptions,
} from "./leafControllerTypes";
import { mountLeafHeader, type LeafHeaderHandle } from "./leafHeader";
import { mountLeafRail, type LeafRailHandle } from "./leafRail";
import { readNotePayload } from "./saveCas";
import type { NoteIO } from "./types";

export {
  mergePendingBatches,
  type EditorLeafVisibilityLike,
  type MarkdownLeafControllerOptions,
};

function addUnsubscribe(
  store: DisposableStore,
  handle: IDisposable | (() => void) | undefined,
): void {
  if (!handle) return;
  store.add(typeof handle === "function" ? handle : () => handle.dispose());
}

/**
 * Imperative owner of a single Markdown editor leaf: mounts the CodeMirror
 * host, inline title header, conflict banner, loading state, status line,
 * margin outline rail, and context menu directly into DOM without React.
 */
export class MarkdownLeafController {
  readonly leafId: string;
  readonly controller: EditorController;
  readonly io: NoteIO;
  readonly element: HTMLDivElement;

  private readonly services: EditorViewServices;
  private readonly leaf?: EditorLeafVisibilityLike;
  private readonly disposables = new DisposableStore();
  private readonly loadingEl: HTMLDivElement;
  private readonly scrollOuterEl: HTMLDivElement;
  private readonly scrollInnerEl: HTMLDivElement;
  private readonly statusLine: StatusLineHandle;
  private readonly contextMenu: LeafContextMenuHost;
  private readonly externalSync: LeafExternalSync;
  private readonly viewStateBinding: LeafViewStateBinding;

  private host: EditorHostHandle | null = null;
  private mountSeq = 0;
  private view: EditorView | null = null;
  private header: LeafHeaderHandle | null = null;
  private rail: LeafRailHandle | null = null;
  private scrollHeaderCleanup: (() => void) | null = null;
  private conflictBanner: ConflictBannerHandle | null = null;
  private tab: ViewTabInfo;
  private prevPath: string;
  private loadedPath: string | null = null;
  private failedPath: string | null = null;
  private status: string | null = null;
  private saveStatus: SaveStatus = "saved";
  private conflict = false;
  private visible = true;
  private pruneTimer: ReturnType<typeof setTimeout> | null = null;
  private mounted = false;
  private disposed = false;

  constructor(options: MarkdownLeafControllerOptions) {
    this.leafId = options.leafId;
    this.services = options.services;
    this.leaf = options.leaf;
    this.tab = options.initialTab;
    this.prevPath = options.initialTab.path;
    this.visible = options.leaf?.isVisible ? options.leaf.isVisible() : true;

    this.statusLine = mountStatusLine(null);
    this.statusLine.element.hidden = true;
    const shell = createLeafShellDom(this.statusLine.element);
    this.element = shell.element;
    this.loadingEl = shell.loadingEl;
    this.scrollOuterEl = shell.scrollOuterEl;
    this.scrollInnerEl = shell.scrollInnerEl;

    const setStatus = (nextStatus: string | null): void => {
      this.status = nextStatus;
      this.statusLine.setStatus(nextStatus);
      this.syncLoadingState();
    };
    const setSaveStatus = (nextSaveStatus: SaveStatus): void => {
      this.saveStatus = nextSaveStatus;
    };

    this.io = options.createIO
      ? options.createIO({ setStatus, setSaveStatus })
      : createNoteIO({
          transport: this.services.directTransport!,
          endpoints: this.services.endpoints!,
          setStatus,
          setSaveStatus,
          getPastePolicy: () => this.services.getPastePolicy?.(),
          refreshTree: this.services.refreshVaultTree,
          getActiveNote: this.services.getActiveNote,
          cache: this.services.noteIoCache,
        });

    const initialTab = this.tab;
    const initialRead =
      !initialTab.path.startsWith("view://") &&
      getEditorControllerRegistry()?.getLatestDocText(initialTab.path, this.leafId) === undefined
        ? readNotePayload(this.io, initialTab.path) : undefined;
    void initialRead?.catch(() => {});

    this.contextMenu = createLeafContextMenuHost(
      this.services,
      options.keybindingService,
    );

    const controllerOptions = {
      leafId: this.leafId,
      io: this.io,
      services: this.services,
      keybindingService: options.keybindingService,
      currentTab: this.tab,
      setContextMenuState: (state: unknown) => {
        this.contextMenu.setState(
          state as Parameters<LeafContextMenuHost["setState"]>[0],
        );
      },
      onStatus: setStatus,
      onConflictChange: (conflicted: boolean) => this.setConflict(conflicted),
      onTableCursorChange: (cursor: { inTable: boolean; row: number; col: number } | null) => {
        const tableCursor = this.services.tableCursor;
        if (!tableCursor) throw new Error("EditorViewServices.tableCursor is required.");
        tableCursor.getState().setTableCursor(cursor);
      },
      onDocumentReady: (path: string) => {
        this.failedPath = null;
        this.loadedPath = path;
        this.syncLoadingState();
        this.requestMeasureIfReady();
      },
      onDocumentLoadError: (path: string) => {
        this.failedPath = path;
        this.syncLoadingState();
      },
      isIndexing: () => this.services.isIndexing?.() ?? false,
    };

    const controller = options.createController
      ? options.createController(controllerOptions)
      : new EditorController(controllerOptions);
    this.controller = controller;

    this.externalSync = new LeafExternalSync({
      services: this.services,
      controller,
      io: this.io,
      getTab: () => this.tab,
      getView: () => this.view,
      isDisposed: () => this.disposed,
      isActiveNow: () => this.isLeafActiveNow(),
    });

    this.viewStateBinding = new LeafViewStateBinding(
      this.services,
      options.registerViewStateProvider,
      () => controller.captureCurrentViewState(),
    );
    this.viewStateBinding.register(this.tab.id);
    this.syncLoadingState();

    const mountHost = options.mountHost ?? mountEditorHost;
    const token = ++this.mountSeq;
    const mount = (state: EditorState): void => {
      if (this.disposed || this.view) return;
      const host = mountHost({
        initialState: state,
        onReady: (view) => this.handleViewReady(view),
        className: "min-h-0 flex-1",
      });
      this.host = host;
      this.scrollInnerEl.append(host.element);
    };
    void (async () => {
      while (!this.disposed && token === this.mountSeq && !this.view) {
        const tab = this.currentLeafTab();
        controller.setCurrentTab(tab);
        const prefetched =
          initialRead && tab.id === initialTab.id && tab.path === initialTab.path &&
          (tab.docEpoch ?? 0) === (initialTab.docEpoch ?? 0) ? initialRead : undefined;
        const state = await controller.prepareInitialState(tab, prefetched);
        if (this.disposed || token !== this.mountSeq || this.view) return;
        const current = this.currentLeafTab();
        if (current.id !== tab.id || current.path !== tab.path ||
            (current.docEpoch ?? 0) !== (tab.docEpoch ?? 0)) continue;
        if (!state) continue;
        mount(state);
        return;
      }
    })();
    this.bindLifecycle();
    void this.externalSync.flushPending();
  }

  getView(): EditorView | null {
    return this.view;
  }

  getStatus(): string | null {
    return this.status;
  }

  getSaveStatus(): SaveStatus {
    return this.saveStatus;
  }

  isConflict(): boolean {
    return this.conflict;
  }

  getViewState(): unknown {
    return this.controller.captureCurrentViewState();
  }

  mountInto(containerEl: HTMLElement): void {
    if (this.disposed) return;
    this.mounted = true;
    containerEl.replaceChildren(this.element);
    this.header?.focusPendingTitle();
    this.requestMeasureIfReady();
  }

  /** Re-target this leaf to an updated tab/state payload without remounting CM6. */
  updateTab(nextTab: ViewTabInfo): void {
    if (this.disposed) return;
    const prevTab = this.tab;
    if (nextTab.id !== prevTab.id) {
      this.prevPath = prevTab.path;
      this.viewStateBinding.rebind(nextTab.id, this.prevPath);
    } else if (nextTab.path !== prevTab.path) {
      this.prevPath = prevTab.path;
    }
    this.tab = nextTab;
    this.header?.updateTab(nextTab);
    this.syncLoadingState();

    const switchNeeded =
      nextTab.id !== prevTab.id ||
      nextTab.path !== prevTab.path ||
      nextTab.line !== prevTab.line ||
      nextTab.subpath !== prevTab.subpath ||
      nextTab.docEpoch !== prevTab.docEpoch ||
      nextTab.focusOnOpen !== prevTab.focusOnOpen;

    if (switchNeeded) {
      this.controller.setCurrentTab(nextTab);
      void this.controller.showTab(nextTab);
      void this.externalSync.flushPending();
    } else {
      this.controller.setCurrentTab(nextTab);
    }

    if (this.view && nextTab.viewMode !== prevTab.viewMode) {
      this.controller.setMode(nextTab.viewMode ?? "edit");
    }
    this.requestMeasureIfReady();
  }

  onShow(): void {
    if (this.disposed) return;
    this.visible = true;
    afterPaint(() => {
      if (this.disposed) return;
      this.requestMeasureIfReady();
      void this.externalSync.flushPending();
    });
  }

  onHide(): void {
    if (this.disposed) return;
    this.visible = false;
  }

  cancelDeferredDispose(): void {
    this.mounted = true;
  }

  markDetached(): void {
    this.mounted = false;
  }

  isMounted(): boolean {
    return this.mounted;
  }

  dispose(options: { flushAndDestroy?: boolean } = {}): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mounted = false;

    if (this.pruneTimer !== null) {
      clearTimeout(this.pruneTimer);
      this.pruneTimer = null;
    }

    this.mountSeq += 1;
    this.viewStateBinding.dispose(this.tab.path || this.prevPath);

    this.disposables.dispose();
    this.contextMenu.destroy();
    this.conflictBanner?.destroy();
    this.conflictBanner = null;
    this.header?.destroy();
    this.header = null;
    this.rail?.destroy();
    this.rail = null;
    this.scrollHeaderCleanup?.();
    this.scrollHeaderCleanup = null;
    this.statusLine.destroy();
    this.element.remove();

    if (options.flushAndDestroy === false) return;

    this.controller.flushIfDirty(this.tab.id);
    if (this.dirtyCount() === 0) {
      this.controller.destroy();
      this.host?.destroy();
      this.view = null;
      return;
    }

    // Keep the controller and its lease alive if a flush fails so unsaved
    // edits remain recoverable.
    void this.controller.prune().finally(() => {
      if (this.dirtyCount() === 0) {
        this.controller.destroy();
        this.host?.destroy();
        this.view = null;
      }
    });
  }

  private dirtyCount(): number {
    return typeof this.controller.getDirtyDocPaths === "function"
      ? this.controller.getDirtyDocPaths().length
      : 0;
  }

  private currentLeafTab(): ViewTabInfo {
    return this.tab;
  }

  private handleViewReady(view: EditorView): void {
    this.view = view;
    this.contextMenu.setView(view);
    this.controller.setView(view);
    if (typeof attachScrollHeader === "function" && view.scrollDOM && view.dom) {
      const titleSlot = document.createElement("div");
      this.scrollHeaderCleanup = attachScrollHeader(view, titleSlot);
      this.header = mountLeafHeader({
        slot: titleSlot,
        services: this.services,
        initialTab: this.tab,
        onSubmit: this.controller.focusBodyFromTitle,
      });
    }
    if (typeof view.state?.field === "function") {
      this.rail = mountLeafRail(view);
      this.scrollInnerEl.append(this.rail.element);
    }
    this.controller.setMode(this.tab.viewMode ?? "edit");
    this.requestMeasureIfReady();
  }

  private setConflict(conflicted: boolean): void {
    this.conflict = conflicted;
    if (conflicted && !this.conflictBanner) {
      this.conflictBanner = mountConflictBanner({
        onKeepMine: () => {
          void this.controller.keepMine(this.tab.id);
        },
        onDiscard: () => {
          void this.controller.reloadActiveFromDisk();
        },
        onSaveConflictCopy: () => {
          void this.controller.saveConflictCopy(this.tab.id);
        },
      });
      this.element.prepend(this.conflictBanner.element);
    } else if (!conflicted && this.conflictBanner) {
      this.conflictBanner.destroy();
      this.conflictBanner = null;
    }
  }

  private syncLoadingState(): void {
    const { loading, loadFailed } = computeLeafLoadState(
      this.tab.path,
      this.loadedPath,
      this.failedPath,
    );
    this.loadingEl.hidden = !loading && !loadFailed;
    if (loadFailed) this.loadingEl.textContent = this.status ?? "Unable to open note";
    else if (loading) this.loadingEl.textContent = "Loading…";
    this.scrollOuterEl.hidden = loading || loadFailed;
    if (!loading && !loadFailed) this.header?.focusPendingTitle();
  }

  private requestMeasureIfReady(): void {
    const { loading, loadFailed } = computeLeafLoadState(
      this.tab.path,
      this.loadedPath,
      this.failedPath,
    );
    if (!loading && !loadFailed && typeof this.view?.requestMeasure === "function") {
      this.view.requestMeasure();
    }
  }

  private isLeafActiveNow(): boolean {
    if (!this.visible) return false;
    if (this.leaf?.isVisible) return this.leaf.isVisible();
    return this.services.isActiveEditorLeaf?.(this.leafId) ?? true;
  }

  private bindLifecycle(): void {
    const add = (handle: IDisposable | (() => void) | undefined) =>
      addUnsubscribe(this.disposables, handle);
    add(getEditorControllerRegistry()?.register(this.leafId, this.controller));
    add(
      this.services.onTabStructureChanged(() => {
        if (this.pruneTimer !== null) clearTimeout(this.pruneTimer);
        this.pruneTimer = setTimeout(() => {
          this.pruneTimer = null;
          if (!this.disposed) void this.controller.prune();
        }, 0);
      }),
    );
    bindLeafVisibility(this.leaf, () => this.onShow(), () => this.onHide(), add);
    add(
      this.services.onVaultTreeChanged?.(() =>
        this.externalSync.handleVaultTreeChanged(),
      ),
    );
    add(
      this.services.onIndexingSettled?.(() =>
        this.externalSync.handleIndexingSettled(),
      ),
    );
    this.disposables.addEventListener(document, MERMAID_APPEARANCE_EVENT, () => {
      if (this.view) requestPreviewRebuild(this.view);
    });
    this.disposables.addEventListener(window, "blur", () => {
      this.controller.flushIfDirty(this.tab.id);
    });
    add(
      this.services.onFileChanged?.((batch) =>
        this.externalSync.handleFileChanged(batch),
      ),
    );
  }
}

export function createMarkdownLeafController(
  options: MarkdownLeafControllerOptions,
): MarkdownLeafController {
  return new MarkdownLeafController(options);
}
