import { RunOnceScheduler } from "@workspace/ui";
import { createSpellcheck } from "@workspace/platform";
import {
  Compartment,
  EditorSelection,
  EditorState,
  Text,
  Transaction,
  type ChangeSet,
  type Extension,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { foldEffect, unfoldEffect } from "@codemirror/language";
import { historyField } from "@codemirror/commands";
import {
  DEFAULT_EDITOR_SETTINGS,
  editorSettingsCompartment,
  editorSettingsExtensions,
  type EditorExtensionGroups,
  type EditorSettings,
  buildPluginExtensions,
  captureFoldInfo,
  collectNoteOutline,
  foldSettingsCompartment,
  foldSettingsConfig,
  foldSettingsExtensions,
  renderModeFacet,
  unfoldDisabledFolds,
  contextMenuExtension,
  createEditorExtensionGroups,
  parsePluginExtension,
  readingModeExtras,
  requestPreviewRebuild,
} from "@workspace/editor";
import { cancelSubpathReveal, revealSubpathInView, subpathFlashField, subpathFlashTheme, subpathResolverFacet } from "@workspace/editor/live-preview";
import { RAIL_PROVIDERS } from "../railProviders";
import {
  resolveSubpathSync,
  scanDocumentItemsSync,
  scanNoteOutlineSync,
} from "../wikilink-wasm";
import { installPluginRuntime } from "../pluginRuntime";
import { useKeybindingService } from "@workspace/keybindings/react";
import {
  getViewEndpoints,
  getViewServices,
  isDocumentConflictError,
  type ViewServices,
  type ViewTabInfo,
} from "@workspace/views";
import type { LeafMode } from "@workspace/utils";
import type { FoldInfo } from "@workspace/editor";
import {
  BODY_CACHE_LIMIT,
  cacheDoc as cacheDocIn,
  dehydrateDoc,
  evictLruDocs,
  HOT_STATE_LIMIT,
  type DehydratedCaches,
} from "../pruneCache";
import { editFrontmatter, initFrontmatterWasm } from "../frontmatter";
import { AUTOSAVE_DEBOUNCE_MS } from "../saveManager";
import { openExternalUrl, openLinkedNote } from "./linkFetch";
import { focusBodyAt } from "../focusBody";
import { linkSurfaceConfig } from "./linkSurface";
import { createDocChangedListener } from "./viewEvents";
import { showPasteAsPicker } from "../pasteAsPicker";
import { closeComposerStep, showComposerStep } from "../composerOverlay";
import { EditorViewStateAdapter } from "../adapter/editorViewStateAdapter";
import { PropertiesCollapseState } from "./propertiesCollapse";
import { restoreFoldsInView } from "./foldRestore";
import type {
  EditorControllerOptions,
  NoteIO,
  SaveConflictCopyResult,
} from "./types";
import {
  NoteCasTracker,
  findSiblingSavedFingerprint,
  readNotePayload,
  runCasSave,
  runReloadActiveFromDisk,
  runReloadTabContent,
  runSaveConflictCopy,
  type CasSaveContext,
} from "./saveCas";
import { invalidateNoteCache } from "../noteIO";
import { MarkdownDocumentLeases, createCasSaveContext } from "./documentAdapter";
import { MentionLinkQueue } from "./mentionLinks";
import { useEditorStatusStore, useLightboxStore } from "../../store/editorStatus";
import { benchTrace } from "@workspace/benchmarks";
import { getEditorControllerRegistry } from "../registry";
import { scheduleBufferInvalidation } from "./bufferInvalidation";
import { HoverPopoverManager } from "../popover/manager";
import {
  leafIsActive,
  publishSelectionStats,
  publishStatusStats,
  queueDocStats,
  registerWorkingCopy,
} from "./paneStatus";
let anonymousControllerSeq = 0;
// Install the plugin-extension runtime as soon as the (lazy) editor chunk
// evaluates — shared/useLeafServices reads it synchronously and is the only
// consumer (constructor + compartment reconfigure).
installPluginRuntime({ parsePluginExtension, buildPluginExtensions });

/**
 * Single owner of the EditorView and the per-tab caching layer.
 *
 * Why caches, and why a class:
 * - Documents must survive switches with undo history, cursor, and scroll
 *   intact. That state is deliberately kept OUT of React — the document lives
 *   in CM and typing must never re-render the leaf (the 16ms latency budget).
 * - The `EditorState` cache is a Map keyed by DOCUMENT (its path), because a
 *   tab id is an opaque handle: history navigation repoints it to another
 *   document while the id stays put. Keyed by document, "is this cache entry
 *   still the one I want?" is a lookup, never a diff of remembered fields.
 *   Tab-scoped state (mode, source, scroll, subpath) stays keyed by tab id.
 * - Prune drops documents no open tab names, flushing dirty ones first so a
 *   forced close never loses edits.
 * - Saves always read the cache's current state, never a stale snapshot, so
 *   a save can't "succeed" while persisting pre-edit content.
 *
 * The extension list is built exactly once, here in the constructor. Every
 * state the controller creates afterwards (initial, per-tab, conflict reload)
 * MUST reuse these exact extensions — CM rethrows when a view's state was
 * created with a different extension set, so this is an invariant, not a
 * preference.
 */
interface EditHistoryMemento {
  body?: string;
  history: unknown;
  selection: unknown;
  folds: unknown;
  scroll?: number;
}

export class EditorController {
  /** Empty-doc state for Host's one-time mount. */
  readonly initialState: EditorState;
  readonly services: ViewServices;
  readonly io: NoteIO;
  readonly keybindingService: ReturnType<typeof useKeybindingService>;
  readonly onTabChanged?: () => void;
  onDocumentReady?: (path: string) => void; onDocumentLoadError?: (path: string) => void;
  readonly leafId?: string;

  private view: EditorView | null = null;
  private currentTab: ViewTabInfo | null;
  /**
   * Cached documents, keyed by DOCUMENT (the canonical path).
   *
   * The key IS the identity: "is this state still the document the tab names?"
   * is a lookup in this map, never a comparison of remembered snapshots. Two
   * tabs on one note share an entry; a repoint simply looks up the new key and
   * misses (cold read) instead of reusing the old document.
   *
   * Scope: per pane (one controller per pane). Cross-pane sharing stays
   * path-mirrored through the registry — two panes hold two independent
   * EditorStates for the same document by design (CM6 states are not shareable).
   */
  private docs = new Map<string, EditorState>();
  private historyRing = new Map<string, EditHistoryMemento>();
  private bodyCache = new Map<string, string>();
  /** tabId -> the document it currently names + its epoch. Display metadata
   *  lives in the store; this only maps id → docKey. */
  private tabMetaRef = new Map<string, { docKey: string; docEpoch?: number }>();
  private scrollRef = new Map<string, number>();
  /** Unsaved edits, keyed by DOCUMENT: a doc is dirty regardless of which tab
   *  is showing it. */
  private dirtyDocs = new Set<string>();
  private saveCas = new NoteCasTracker();
  /** This pane's leases on the canonical document authority. */
  private readonly documentLeases: MarkdownDocumentLeases;
  private readonly onConflictChange?: EditorControllerOptions["onConflictChange"];

  private caches(): DehydratedCaches<EditorState, EditHistoryMemento> {
    return {
      docs: this.docs,
      dirty: this.dirtyDocs,
      ring: this.historyRing,
      bodies: this.bodyCache,
    };
  }

  private toMemento(docKey: string, state: EditorState): EditHistoryMemento {
    const body = state.doc.toString();
    const stored = body.length <= BODY_CACHE_LIMIT ? body : undefined;
    if (stored) this.bodyCache.set(docKey, stored);
    else this.bodyCache.delete(docKey);
    const spec = (historyField as unknown as {
      spec: { toJSON?: (value: unknown) => unknown };
    }).spec;
    return {
      body: stored,
      history: spec.toJSON?.(state.field(historyField, false)) ?? null,
      selection: state.selection.toJSON(),
      folds: this.foldRef.get(docKey) ?? null,
      scroll: this.scrollRef.get(this.tabsForDoc(docKey)[0] ?? "") ,
    };
  }

  private cacheDoc(docKey: string, state: EditorState): void {
    cacheDocIn(
      this.caches(),
      docKey,
      state,
      this.appliedDoc?.docKey ?? null,
      (s) => this.toMemento(docKey, s),
    );
  }

  private dehydrate(docKey: string, state: EditorState): void {
    dehydrateDoc(this.caches(), docKey, state, (s) => this.toMemento(docKey, s));
  }

  private restoreMemento(docKey: string, m: EditHistoryMemento): EditorState | null {
    if (m.body === undefined) return null;
    if (m.folds !== null) this.foldRef.set(docKey, m.folds as FoldInfo);
    if (m.scroll !== undefined && this.currentTab) {
      this.scrollRef.set(this.currentTab.id, m.scroll);
    }
    return EditorState.fromJSON(
      { doc: m.body, selection: m.selection, history: m.history },
      { extensions: this.extensions },
      m.history !== null ? { history: historyField } : undefined,
    );
  }

  /** Edit counter per document. The save coordinator retries only when this
   *  moved during a write — "still dirty" also describes a FAILED write, and
   *  retrying on that spins. */
  private docRev = new Map<string, number>();
  /**
   * The document currently handed to the EditorView. Saves MUST read
   * `view.state` only when this matches the document being written: between a
   * tab repoint and the async swap, `currentTab` already names the incoming
   * document while the view still renders the outgoing one.
   */
  private appliedDoc: { tabId: string; docKey: string } | null = null;
  private readonly mentionLinks = new MentionLinkQueue(
    () => this.view,
    () => this.appliedDoc?.docKey ?? null,
  );
  private saveTimer: number | NodeJS.Timeout | undefined;
  /** The document the debounced autosave was armed for (see `scheduleSave`). */
  private pendingSave: { tabId: string; docKey: string } | null = null;
  private statsScheduler: RunOnceScheduler;
  private selectionStatsScheduler: RunOnceScheduler;
  private foldPersistScheduler: RunOnceScheduler;
  private pendingSelectionState?: EditorState;
  private modeCompartment = new Compartment();
  private pluginCompartment = new Compartment();
  private pluginUnsubscribe?: () => void;
  private settingsUnsubscribe?: () => void;
  private editorSettings: EditorSettings;
  /** Per-tab raw-source mode (command-only; never a topbar view mode). */
  private sourceModeRef = new Map<string, boolean>();
  private consumedSubpathRef = new Map<string, string>();
  private readonly onTableCursorChange?: EditorControllerOptions["onTableCursorChange"];
  private readonly isIndexing?: EditorControllerOptions["isIndexing"];
  /** Folded line ranges per DOCUMENT, in memory only (folds are a property of
   *  the text, so they survive tab switches and renames via `rekeyDoc`). */
  private foldRef = new Map<string, FoldInfo>();
  /** Reading-mode Properties block collapse state, per DOCUMENT. Two tabs on
   *  one note converge. Obsidian's main view keeps one global collapse flag;
   *  only embeds/hover previews read it from per-file fold info. */
  private propertiesCollapse = new PropertiesCollapseState();
  private currentMode: "edit" | "reading" = "edit";
  private extensions: Extension[];
  private sharedExtensions: Extension[] = [];
  private updateListener?: Extension;
  /** Monotonic load token to cancel in-flight showTab reads when a newer tab open starts. */
  private loadToken = 0;
  private hoverPopoverManager: HoverPopoverManager;
  refreshStatusStats = (): void => {
    if (this.view)
      publishStatusStats(this.view.state, this.services, this.leafId, (state) =>
        this.applySelectionStats(state),
      );
  };
  /** Dirty/flush surface this pane exposes to the app-wide working-copy
   *  registry (ADR-090). The registry — not the tabs store — is the authority
   *  for unsaved changes; `markTabDirty` only mirrors them onto tab chrome. */
  private readonly workingCopyRegistration: import("@workspace/ui").IDisposable;
  constructor(options: EditorControllerOptions) {
    this.leafId = options.leafId;
    const anonymousId = ++anonymousControllerSeq;
    // The working-copy registry is the app-wide authority for unsaved changes
    // (ADR-090); this pane contributes its dirty + flush surface.
    this.workingCopyRegistration = registerWorkingCopy(
      getViewServices()?.workingCopies,
      {
      leafId: this.leafId,
      anonymousId,
      path: () => this.appliedDoc?.docKey ?? this.currentTab?.path ?? "",
      isDirty: () => this.dirtyDocs.size > 0,
      dirtyPaths: () => this.getDirtyDocPaths(),
    });
    this.io = options.io;
    this.services = options.services;
    this.documentLeases = new MarkdownDocumentLeases(
      {
        io: this.io,
        sharedAuthority: () =>
          this.services.documentAuthority ?? getViewServices()?.documentAuthority,
        currentPath: () => this.currentTab?.path ?? null,
        appliedPath: () => this.appliedDoc?.docKey ?? null,
        liveView: () => this.view,
        cachedState: (path) => this.docs.get(path),
        cachedText: (path) => this.bodyCache.get(path),
        cacheState: (path, state) => this.cacheDoc(path, state),
        setSavedText: (path, text) => this.saveCas.setSavedText(path, text),
        markDirty: (path) => {
          this.dirtyDocs.add(path);
        },
        clearDirty: (path) => {
          this.dirtyDocs.delete(path);
        },
        noteSaved: (path) => this.services.emitLifecycleEvent?.("workspace:note-saved", { path }),
        cancelScheduledSave: (path) => this.cancelScheduledSave(path),
        projectDirty: (path) => this.projectDirty(path),
        isDirty: (path) => this.dirtyDocs.has(path),
        onConflictChange: (conflict) => this.onConflictChange?.(conflict),
      },
      options.leafId ?? `editor:${anonymousId}`,
    );
    // One external-change subscription for every leased document in this
    // pane (the authority ref-counts across panes and leaves).
    if (this.services.onFileChanged) {
      this.documentLeases.attachExternalSource(this.services.onFileChanged);
    }
    this.keybindingService = options.keybindingService;
    this.currentTab = options.currentTab;
    this.onDocumentReady = options.onDocumentReady;
    this.onDocumentLoadError = options.onDocumentLoadError;
    this.onTableCursorChange = options.onTableCursorChange;
    this.onConflictChange = options.onConflictChange;
    this.isIndexing = options.isIndexing;
    this.editorSettings =
      options.services.getEditorSettings?.() ?? DEFAULT_EDITOR_SETTINGS;
    this.hoverPopoverManager = new HoverPopoverManager({
      // The same canonical link fragment every editor surface carries:
      // source-scoped resolution, note-embed reads and subpath slicing.
      ...linkSurfaceConfig(this.services, () => this.currentTab?.path ?? null),
      readFile: (path) => this.io.readFile(path),
      onOpenLink: this.handleOpenLink,
      onOpenTag: this.handleOpenTag,
      openExternalLink: this.openExternalLink,
      parseFrontmatter: this.io.parseFrontmatter,
      isMermaidTrusted: this.services.isMermaidTrusted,
      trustMermaidVault: this.services.trustMermaidVault,
      runQuery: this.io.runQuery,
      runTasksQuery: this.io.runTasksQuery,
      keybindingService: this.keybindingService,
    });

    this.statsScheduler = new RunOnceScheduler(() => {
      if (!this.view) return;
      publishStatusStats(this.view.state, this.services, this.leafId, (state) =>
        this.applySelectionStats(state),
      );
    }, 200);

    this.selectionStatsScheduler = new RunOnceScheduler(() => {
      if (this.pendingSelectionState) {
        this.applySelectionStats(this.pendingSelectionState);
      }
    }, 20);

    // Obsidian saves fold state 500 ms after the user folds. The workspace
    // flush also harvests view state on close; a crash can otherwise drop the
    // last fold action.
    this.foldPersistScheduler = new RunOnceScheduler(() => {
      this.persistCurrentViewState();
    }, 500);

    const updateListener = createDocChangedListener({
      getCurrentTab: () => this.currentTab,
      onEdit: (tabId, state, isRemote, changes, isAuthorityApply) => {
        // Mirror the edited state into the document cache. Saves read from the
        // cache — without this they'd persist the pre-edit document.
        const docKey = this.docKeyForTab(tabId);
        if (docKey) {
          this.cacheDoc(docKey, state);
          this.docRev.set(docKey, (this.docRev.get(docKey) ?? 0) + 1);
        }
        const wasDirty = docKey ? this.dirtyDocs.has(docKey) : false;
        const backToSaved = docKey && wasDirty ? this.reconcileDirtyWithSaved(docKey, state.doc) : false;
        if (!wasDirty && !backToSaved) {
          if (docKey) this.dirtyDocs.add(docKey);
          this.services.markTabDirty(tabId, true);
          this.io.setSaveStatus("unsaved");
        }

        // Broadcast by the DOCUMENT that actually changed, not by whatever the
        // store's active tab happens to name: during a repoint swap those
        // differ, and forwarding B's offsets into A (or vice versa) corrupts
        // the sibling pane.
        if (!isRemote && docKey) {
          getEditorControllerRegistry()?.broadcastChanges(
            docKey,
            changes,
            this.leafId,
          );
          if (!wasDirty && !backToSaved) {
            getEditorControllerRegistry()?.notifyDirty(docKey, this.leafId);
          }
        }
        // A sibling's forwarded edit dirties this pane too; an authority
        // apply is remote history, not an edit. The authority owns the
        // debounce and the single-flight write for leased documents; the
        // registry timer is the fallback for an unleased pane.
        if (!backToSaved && docKey && (!isRemote || !isAuthorityApply)) {
          const lease = this.documentLeases.lease(docKey);
          if (lease) lease.mutated();
          else if (!isRemote) {
            if (this.leafId && getEditorControllerRegistry()?.has(this.leafId)) {
              getEditorControllerRegistry()?.scheduleSave(docKey, this.leafId);
            } else {
              this.scheduleSave();
            }
          }
        }

        // Debounce word & character count updates (never per-keystroke in React)
        if (this.currentTab?.id === tabId) {
          this.statsScheduler.schedule();
        }
      },
      onSelectionChange: (state) => {
        this.queueSelectionStats(state);
      },
    });
    const groups = this.editGroups(options.onTableCursorChange);
    // Shared extensions live outside the compartment — present in both modes.
    // The compartment holds mode-specific extensions (edit or reading).
    const sharedExtensions: Extension[] = [
      ...groups.base,
      ...groups.syntax,
      ...groups.livePreview,
      // Canonical subpath matching (ADR-0145) plus the reveal flash; present in
      // both edit and reading mode so links behave the same in each.
      subpathResolverFacet.of(resolveSubpathSync),
      subpathFlashField,
      subpathFlashTheme,
      contextMenuExtension(options.setContextMenuState),
      EditorView.updateListener.of((update) => {
        const persist = update.transactions.some((transaction) =>
          transaction.effects.some(
            (effect) => effect.is(foldEffect) || effect.is(unfoldEffect),
          ),
        );
        if (persist) this.foldPersistScheduler.schedule();
      }),
    ];
    const editExtensions: Extension[] = [
      ...groups.input,
      ...groups.suggestions,
      ...groups.links,
      ...groups.blockWidgets,
    ];

    const pluginExtensions =
      (this.services.getPluginExtensions?.() as Extension[]) ?? [];

    this.sharedExtensions = sharedExtensions;
    this.updateListener = updateListener;
    this.extensions = this.assembleExtensions(editExtensions, pluginExtensions);
    if (this.services.onEditorSettingsChanged) {
      this.settingsUnsubscribe = this.services.onEditorSettingsChanged(
        (settings) => this.applyEditorSettings(settings),
      );
    }

    if (this.services.subscribePluginExtensions) {
      this.pluginUnsubscribe = this.services.subscribePluginExtensions(() => {
        this.updatePluginExtensions();
      });
    }

    this.initialState = EditorState.create({
      doc: "",
      extensions: this.extensions,
    });
  }

  /** Edit-mode extension groups. The constructor wires two callback-only
   * extras on top (context menu, table-cursor reporting); the reading →
   * edit mode switch rebuilds the plain groups, so those extras are
   * constructor- (and initial-mount-) only by design. */
  private editGroups(
    onTableCursorChange?: EditorControllerOptions["onTableCursorChange"],
  ): EditorExtensionGroups {
    return createEditorExtensionGroups({
      settings: this.editorSettings,
      rail: { providers: RAIL_PROVIDERS, scanDocumentItems: scanDocumentItemsSync },
      isIndexing: this.isIndexing,
      isMermaidTrusted: this.services.isMermaidTrusted,
      trustMermaidVault: this.services.trustMermaidVault,
      onFetchLinks: this.io.onFetchLinks,
      onFetchTags: this.io.onFetchTags,
      onHoverLink: (hover) => this.hoverPopoverManager.show(hover),
      onHoverLeave: (anchorEl) => this.hoverPopoverManager.onLeave(anchorEl),
      onDismissHover: () => this.hoverPopoverManager.dismiss(),
      onFetchNoteOutline: async (target) => {
        const resolved = target ? this.services.findLinkTarget(target, this.currentTab?.path) : null;
        if (!target || resolved?.path === this.currentTab?.path)
          return collectNoteOutline(this.view?.state.doc.toString() ?? "", scanNoteOutlineSync);
        if (resolved?.type !== "note" || !resolved.path) return { headings: [], blocks: [] };
        // Unsaved edits in any pane are canonical; fall back to disk (ADR-0140).
        const text = getEditorControllerRegistry()?.getLatestDocText(resolved.path, this.leafId)
          ?? this.getLoadedDocTextForPath(resolved.path) ?? await this.io.readFile(resolved.path);
        return collectNoteOutline(text, scanNoteOutlineSync);
      },
      onOpenLink: this.handleOpenLink,
      onOpenTag: this.handleOpenTag,
      openExternalLink: this.openExternalLink,
      spellcheckLookup: createSpellcheck(
        this.services.endpoints ?? getViewEndpoints(),
      ),
      onPasteImage: this.io.onPasteImage,
      pickImage: this.io.pickImage,
      // Rich-paste policy (Files & links settings) applied at paste time via
      // the shell-provided seam — the feature never imports settings. The
      // extension owns the mode decision so an ambiguous paste can offer
      // BOTH flavors through the Paste-As chooser.
      onPasteHtml: this.io.onPasteHtml,
      onPasteLanded: this.io.onPasteLanded,
      getPasteMode: () =>
        this.services.getPastePolicy?.().defaultPasteMode ?? "smart",
      onAmbiguousPaste: (request, resolve) =>
        showPasteAsPicker(request, resolve),
      onComposerStep: (request, resolve) => showComposerStep(request, resolve),
      onComposerClose: (sessionId) => closeComposerStep(sessionId),
      onPasteFile: this.io.onPasteFile,
      isFrontmatterCollapsed: () => this.isFrontmatterCollapsed(),
      setFrontmatterCollapsed: (collapsed) =>
        this.setFrontmatterCollapsed(collapsed),
      urlLinkFormatter: (url, selected) => {
        const mode = this.services.getPastePolicy?.().pastedUrlMode ?? "smart";
        const inner = selected.trim()
          ? this.io.urlLinkFormatter?.(url, selected)
          : null;
        if (mode === "never") return null;
        if (inner) return inner;
        if (mode === "always") return `[${url}](${url})`;
        return null;
      },
      parseFrontmatter: this.io.parseFrontmatter,
      editFrontmatter,
      runQuery: this.io.runQuery,
      runTasksQuery: this.io.runTasksQuery,
      onToggleTask: this.toggleTask,
      onEditTask: this.services.onEditTask,
      ...linkSurfaceConfig(this.services, () => this.currentTab?.path ?? null),
      onTableCursorChange,
      openImageLightbox: (items, initialIndex, sourceRect) => {
        useLightboxStore
          .getState()
          .openLightbox(
            items,
            initialIndex,
            sourceRect,
            this.view
              ? { view: this.view, selection: this.view.state.selection }
              : undefined,
          );
      },
    });
  }

  handleOpenLink = (
    linkName: string,
    options?: { mode?: LeafMode; subpath?: string },
  ) => {
    openLinkedNote(linkName, this.services, (status) => this.io.setStatus(status), this.currentTab?.path, options);
  };

  /**
   * Delegates task toggling to view services, which flushes dirty editor
   * state before Rust mutates disk and syncs all open panes.
   */
  toggleTask = async (path: string, line: number) => {
    return (await this.services.onToggleTask?.(path, line)) ?? null;
  };

  /** `#tag` pill click — open search with `tag:<tag>` (shell-provided
   *  LeafServices seam; the tantivy `tag:` operator matches tag identity). */
  handleOpenTag = (tag: string) => {
    this.services.openSearch?.(`tag:${tag}`);
  };
  /** Open an external http(s) link in the system browser (host open_url),
   * injected into the reading-mode link handler — never `window.open` in the
   * WebView. */
  openExternalLink = (url: string) => {
    openExternalUrl(url, this.services.endpoints ?? getViewEndpoints());
  };

  /** Set the live view (called once Host reports its EditorView). */
  setView(view: EditorView) {
    this.appliedDoc = null; // New EditorView starts empty; force showTab to populate it.
    this.view = view;
    if (this.currentTab) void this.showTab(this.currentTab);
  }

  /** The live EditorView, if the host has reported it yet. */
  getView(): EditorView | null {
    return this.view;
  }

  /** Switch between edit and reading mode by reconfiguring the mode compartment.
   * Scroll position and undo history survive the switch (CM6 reuses the state). */
  setMode(mode: "edit" | "reading", force = false) {
    if (!force && mode === this.currentMode) return;
    if (this.currentTab && this.view) {
      this.foldRef.set(this.currentTab.path, captureFoldInfo(this.view.state));
    }
    this.currentMode = mode;
    const view = this.view;
    if (!view) return;

    if (mode === "reading") {
      view.dispatch({
        effects: [
          this.modeCompartment.reconfigure(
            readingModeExtras({
              runQuery: this.io.runQuery,
              runTasksQuery: this.io.runTasksQuery,
              onOpenLink: this.handleOpenLink,
              onOpenTag: this.handleOpenTag,
              openExternalLink: this.openExternalLink,
              onHoverLink: (hover) => this.hoverPopoverManager.show(hover),
              onHoverLeave: (anchorEl) =>
                this.hoverPopoverManager.onLeave(anchorEl),
              onDismissHover: () => this.hoverPopoverManager.dismiss(),
              ...linkSurfaceConfig(
                this.services,
                () => this.currentTab?.path ?? null,
              ),
              parseFrontmatter: this.io.parseFrontmatter,
              isMermaidTrusted: this.services.isMermaidTrusted,
              trustMermaidVault: this.services.trustMermaidVault,
              isFrontmatterCollapsed: () => this.isFrontmatterCollapsed(),
              setFrontmatterCollapsed: (collapsed) =>
                this.setFrontmatterCollapsed(collapsed),
              openImageLightbox: (items, initialIndex, sourceRect) => {
                useLightboxStore.getState().openLightbox(
                  items,
                  initialIndex,
                  sourceRect,
                  this.view
                    ? {
                        view: this.view,
                        selection: this.view.state.selection,
                      }
                    : undefined,
                );
              },
            }),
          ),
        ],
      });
      requestPreviewRebuild(view);
    } else {
      // Revert to edit mode — rebuild edit extensions from the groups.
      view.dispatch({
        effects: [this.modeCompartment.reconfigure(this.editModeExtensions())],
      });
      requestPreviewRebuild(view);
    }
  }

  /** Reveal a tab's subpath once; a later link to the same tab with a new
   *  subpath still reveals (the stored value differs). */
  private revealSubpathOnce(tab: ViewTabInfo): void {
    if (!tab.subpath || !this.view) return;
    if (this.consumedSubpathRef.get(tab.id) === tab.subpath) return;
    this.consumedSubpathRef.set(tab.id, tab.subpath);
    revealSubpathInView(this.view, tab.subpath);
  }

  private restoreFolds(path: string): void {
    if (this.view) restoreFoldsInView(this.view, this.foldRef.get(path));
  }

  /** Update the tab's stored view state and its per-file memento now. */
  private persistCurrentViewState(): void {
    if (!this.currentTab || !this.view) return;
    const viewState = EditorViewStateAdapter.capture(
      this.view,
      this.currentMode,
      this.isSourceMode(),
      this.propertiesCollapse.isCollapsed(this.currentTab.path),
    );
    this.services.setTabViewState?.(this.currentTab.id, viewState);
    this.services.persistFileViewState?.(this.currentTab.path, viewState);
  }

  /** Re-read settings and apply them now (defensive path for commands that
   *  mutate a setting outside the subscription, e.g. the palette toggles). */
  syncEditorSettings(): void {
    const settings = this.services.getEditorSettings?.();
    if (settings) this.applyEditorSettings(settings);
  }

  /** True when the active tab is in raw-source mode. */
  isSourceMode(): boolean {
    return this.currentTab
      ? (this.sourceModeRef.get(this.currentTab.id) ?? false)
      : false;
  }

  isFrontmatterCollapsed(): boolean {
    return this.propertiesCollapse.isCollapsed(
      this.appliedDoc?.docKey ?? this.currentTab?.path,
    );
  }

  /** One authority for widget clicks and palette commands. Update the live DOM
   *  in place: the block widget does not remount on a fold state change. */
  setFrontmatterCollapsed(collapsed: boolean): void {
    const path = this.appliedDoc?.docKey ?? this.currentTab?.path ?? null;
    if (!path) return;
    this.propertiesCollapse.set(path, collapsed);
    this.propertiesCollapse.applyDom(this.view?.contentDOM ?? null, collapsed);
    this.foldPersistScheduler.schedule();
  }

  /** Toggle raw source for the active tab. Reading mode always wins: source
   *  is a property of the editing surface, applied by reconfiguring the edit
   *  compartment (Obsidian's `editorLivePreviewField` toggle). */
  setSourceMode(enabled: boolean): void {
    const tab = this.currentTab;
    if (!tab) return;
    this.sourceModeRef.set(tab.id, enabled);

    const effects = this.modeCompartment.reconfigure(this.editModeExtensions());
    if (this.currentMode === "edit" && this.view) {
      this.view.dispatch({ effects });
      requestPreviewRebuild(this.view);
      // Source mode lives inside the state's compartment, so the cached copy
      // must follow the live one; the flag itself stays per tab and is
      // re-applied on activation by `applyTabViewState`.
      if (this.appliedDoc) {
        this.cacheDoc(this.appliedDoc.docKey, this.view.state);
      }
    }
  }

  toggleSourceMode(): void {
    this.setSourceMode(!this.isSourceMode());
  }

  /** Edit-mode extensions, including the source-mode facet for this tab. */
  private editModeExtensions(): Extension[] {
    const groups = this.editGroups(this.onTableCursorChange);
    return [
      ...groups.input,
      ...groups.suggestions,
      ...groups.links,
      ...groups.blockWidgets,
      ...(this.isSourceMode() ? [renderModeFacet.of("source")] : []),
    ];
  }

  /** The full extension list. `foldSettingsExtensions` is rebuilt from the
   *  current settings so later documents get the new values. */
  private assembleExtensions(
    editExtensions: Extension[],
    pluginExtensions: Extension[],
  ): Extension[] {
    return [
      ...this.sharedExtensions,
      foldSettingsExtensions(this.editorSettings),
      this.modeCompartment.of(editExtensions),
      this.pluginCompartment.of(pluginExtensions),
      ...(this.updateListener ? [this.updateListener] : []),
    ];
  }

  private rebuildExtensions(): void {
    this.extensions = this.assembleExtensions(
      this.editModeExtensions(),
      (this.services.getPluginExtensions?.() as Extension[]) ?? [],
    );
  }

  /** Apply the opening tab's view mode. Skips the reconfigure + forced preview
   * rebuild when the tab is edit-mode and we're already in edit mode: the new
   * state's field create-walk already decorated the doc with the live facets,
   * so reconfiguring the compartment and re-walking would run twice for
   * nothing (the doubled `preview-walk` in the note-open trace). Reading-mode
   * opens still reconfigure unconditionally — their states are created with
   * the edit facets and need the reading restyle. */
  private setTabMode(mode: "edit" | "reading") {
    if (mode === "edit" && this.currentMode === "edit") {
      this.syncSourceMode();
      return;
    }
    this.setMode(mode, true);
  }

  /** Ensure the live edit compartment matches the active tab's source flag. */
  private syncSourceMode(): void {
    if (!this.view || this.currentMode !== "edit") return;
    const wanted = this.isSourceMode();
    const active = this.view.state.facet(renderModeFacet) === "source";
    if (wanted === active) return;
    this.view.dispatch({
      effects: this.modeCompartment.reconfigure(this.editModeExtensions()),
    });
    requestPreviewRebuild(this.view);
  }

  /** Update the status-bar doc stats off the open critical path — the count
   * exists for the status bar only, so a paint's worth of delay is invisible.
   * (The per-keystroke path keeps its synchronous stat via the 200ms debounce
   * in the doc-changed listener.) */

  /** Refresh selection counts with a 20ms debounce (better-word-count parity)
   * so a dragged selection updates live without per-mousemove store writes. */
  private queueSelectionStats(state: EditorState) {
    this.pendingSelectionState = state;
    this.selectionStatsScheduler.schedule();
  }

  /** Publish the live state's selection counts — null when the selection is
   * empty. Skips stale states: a tab switch (setState) can land while a
   * debounce is pending, and only the live document may write stats. */
  private applySelectionStats(state: EditorState) {
    publishSelectionStats(state, this.view?.state, this.services, this.leafId);
  }

  /** Reconfigure dynamic plugin extensions in the editor without rebuilding the view. */
  updatePluginExtensions() {
    const view = this.view;
    if (!view) return;
    const pluginExtensions =
      (this.services.getPluginExtensions?.() as Extension[]) ?? [];
    view.dispatch({
      effects: this.pluginCompartment.reconfigure(pluginExtensions),
    });
  }

  /** Return focus to the note body after the title submits. */
  focusBody = (anchor?: number) => focusBodyAt(this.view, anchor);

  /**
   * Title-submit focus: the title input is still active here, so this bypasses
   * the background guard in focusBodyAt to complete the transfer.
   */
  focusBodyFromTitle = (anchor?: number) => focusBodyAt(this.view, anchor, true);

  /** Current active tab (normally passed by the component on changes). */
  setCurrentTab(tab: ViewTabInfo | null) {
    // Fold persistence is debounced by 500ms. Flush it against the outgoing
    // document before `currentTab` changes, or the timer would capture the
    // incoming view and write it under the new path.
    if (this.foldPersistScheduler.isScheduled) {
      this.foldPersistScheduler.cancel();
      this.persistCurrentViewState();
    }
    if (this.currentTab && this.view) {
      // Capture tab-scoped view state for the outgoing tab, and refresh its
      // document's cache entry from the live view (the freshest copy: cursor
      // and selection only live here).
      const vs = EditorViewStateAdapter.capture(
        this.view,
        this.currentMode,
        this.isSourceMode(),
        this.propertiesCollapse.isCollapsed(this.currentTab.path),
      );
      this.scrollRef.set(this.currentTab.id, vs.scroll.top);
      this.foldRef.set(this.currentTab.path, captureFoldInfo(this.view.state));
      if (this.appliedDoc) {
        this.cacheDoc(this.appliedDoc.docKey, this.view.state);
      }
      const outgoingId = this.currentTab.id;
      setTimeout(() => {
        if (this.view) {
          this.services.setTabViewState?.(outgoingId, vs);
        }
      }, 0);
    }
    this.currentTab = tab;
  }
  /** Capture live viewstate for the active view. */
  captureCurrentViewState() {
    if (!this.view) return null;
    return EditorViewStateAdapter.capture(
      this.view,
      this.currentMode,
      this.isSourceMode(),
      this.propertiesCollapse.isCollapsed(this.currentTab?.path),
    );
  }

  /** Document key a tab currently names (null before it has ever been shown). */
  private docKeyForTab(tabId: string): string | null {
    if (this.appliedDoc?.tabId === tabId) return this.appliedDoc.docKey;
    if (this.currentTab?.id === tabId) return this.currentTab.path;
    return this.tabMetaRef.get(tabId)?.docKey ?? null;
  }

  /** Tab ids currently naming `docKey` — the store's dirty flag is per tab. */
  private tabsForDoc(docKey: string): string[] {
    const ids: string[] = [];
    for (const [id, meta] of this.tabMetaRef) {
      if (meta.docKey === docKey) ids.push(id);
    }
    return ids;
  }

  // Undo/edit reconciliation (ADR-0140/28): reproducing the exact saved
  // bytes clears dirty + pending autosave; conflicted docs stay dirty.
  private reconcileDirtyWithSaved(docKey: string, doc: Text): boolean {
    if (this.hasConflict(docKey) || !this.saveCas.matchesSavedDoc(docKey, doc)) return false;
    if (this.dirtyDocs.delete(docKey)) {
      // The authority's own dirty flag clears too, or its debounced save
      // would still write the document the user just undid back to.
      const lease = this.documentLeases.lease(docKey);
      if (lease) lease.rebase(doc.toString(), lease.revision());
      this.projectDirty(docKey);
      if (this.pendingSave?.docKey === docKey) this.cancelScheduledSave(docKey);
      const registry = getEditorControllerRegistry();
      registry?.cancelScheduledSave(docKey);
      registry?.notifySaved(docKey);
    }
    return true;
  }

  /** Reflect a document's dirty state onto every tab showing it. */
  private projectDirty(docKey: string): void {
    const dirty = this.dirtyDocs.has(docKey);
    for (const id of this.tabsForDoc(docKey)) {
      this.services.markTabDirty(id, dirty);
    }
    // The status bar speaks for the document the STORE names: mid-swap the
    // view may still render a different one, and a background save must stay
    // silent.
    if (this.currentTab?.path === docKey) {
      this.io.setSaveStatus(
        this.hasConflict(docKey) ? "conflict" : dirty ? "unsaved" : "saved",
      );
    }
  }

  /** True when this pane holds a lease for `path` (external reconcile guard). */
  hasLease(path: string): boolean {
    return this.documentLeases.has(path);
  }

  activeTab(): ViewTabInfo | null {
    return this.currentTab;
  }

  isDirty(tabId: string): boolean {
    const docKey = this.docKeyForTab(tabId);
    return docKey ? this.dirtyDocs.has(docKey) : false;
  }

  /** Cache text only — deliberately NOT the live view. The note-open bench
   *  polls this to detect that a cold open refilled the cache; a live-view
   *  fallback would report the previous document and end every rep early. */
  getCachedDocText(tabId: string): string {
    const docKey = this.docKeyForTab(tabId);
    if (!docKey) return "";
    return this.docs.get(docKey)?.doc.toString() ?? "";
  }

  getTabDocText(tabId: string): string | null {
    const docKey = this.docKeyForTab(tabId);
    if (!docKey) return null;
    const state =
      (this.appliedDoc?.docKey === docKey ? this.view?.state : undefined) ??
      this.docs.get(docKey);
    return state ? state.doc.toString() : null;
  }

  linkMention(
    path: string,
    line: number,
    matchText: string,
    target: string,
    startColumn?: number,
    endColumn?: number,
  ): Promise<boolean> {
    return this.mentionLinks.linkMention(
      path,
      line,
      matchText,
      target,
      startColumn,
      endColumn,
    );
  }

  reloadTabContent(path: string) {
    runReloadTabContent(
      this.casSaveContext(),
      path,
      (p) => this.appliedDoc?.docKey === p,
      () => this.view,
      (p, c) => this.setConflictState(p, c),
    );
  }

  /** Drop a document's cached state so its next open performs a real cold
   *  read. Closures between reps don't prune the fixture tab's cache (the
   *  note-open bench relies on this to force every rep to cold-open). */
  discardCachedState(tabId: string) {
    const docKey = this.docKeyForTab(tabId);
    if (docKey) {
      this.documentLeases.discard(docKey);
      this.docs.delete(docKey);
      this.saveCas.delete(docKey);
    }
  }

  /** Drop a document's cached state by its own key (unambiguous: a tab id can
   *  have been repointed since the cache entry was written). */
  discardDocument(path: string) {
    this.documentLeases.discard(path);
    this.docs.delete(path);
    this.saveCas.delete(path);
    invalidateNoteCache(path);
  }

  /**
   * Switch the active tab to the document it names.
   *
   * Identity is the document key (its path), so validity is a LOOKUP:
   * `docs.get(t.path)` hit → reuse (undo, cursor, dirty intact); miss → read.
   * A history repoint therefore cannot serve the previous document — it looks
   * up a different key. Rename/move rekeys the entry in place (see
   * `renameDoc`), so undo and dirty state survive it. Nothing outside this
   * method can make a cached entry look valid for another document, which is
   * exactly what the old snapshot diffing allowed.
   */
  async showTab(t: ViewTabInfo) {
    if (t.path.startsWith("view://")) return;
    this.foldPersistScheduler?.cancel();
    this.hoverPopoverManager.dismiss();
    benchTrace.mark("showTab-start");
    const token = ++this.loadToken;
    const view = this.view;
    if (!view) return;

    const docKey = t.path;
    // Read the previous mapping BEFORE overwriting it: it is what distinguishes
    // "same document, new path" (rename) from "new document" (history).
    const prev = this.tabMetaRef.get(t.id);
    this.tabMetaRef.set(t.id, { docKey, docEpoch: t.docEpoch });

    // The view already renders this document in this tab: re-apply tab-scoped
    // view state only (mode, source, scroll). Same-document early return — but
    // the transient open payload (line/subpath/focus) must still be honored, or
    // jumping to a match inside the note already on screen does nothing.
    if (this.appliedDoc?.docKey === docKey && this.appliedDoc.tabId === t.id) {
      this.applyTabViewState(t);
      if (t.line) this.revealLine(t.line);
      this.revealSubpathOnce(t);
      if (t.focusOnOpen && this.view) {
        this.focusBody(this.view.state.selection.main.head);
      }
      return;
    }

    // Leaving a different document: flush ITS unsaved edits to ITS path before
    // the view swaps. Its cache entry stays — it is keyed by that document.
    // Leaving a different document: flush ITS unsaved edits to ITS path in the background.
    // Its cache entry stays — it is keyed by that document. Capturing the state before
    // the swap ensures the save persists the exact edits without blocking the incoming note.
    const outgoing = this.appliedDoc?.docKey;

    // A different note is about to render: clear the counts the status bar
    // showed for the outgoing one so they cannot describe the wrong note.
    if (leafIsActive(this.services, this.leafId)) {
      useEditorStatusStore.getState().clearStats();
    }
    if (outgoing && outgoing !== docKey && this.dirtyDocs.has(outgoing)) {
      if (this.view) this.cacheDoc(outgoing, this.view.state);
      void this.executeSave(outgoing);
    }

    // Same document, new path (rename/move): the store keeps the epoch, so the
    // cache entry is MOVED rather than re-read — undo, cursor and dirty state
    // survive the repoint. A history repoint mints a new epoch and falls
    // through to a lookup that cannot match the previous document.
    if (
      prev &&
      prev.docKey !== docKey &&
      (prev.docEpoch ?? 0) === (t.docEpoch ?? 0)
    ) {
      this.rekeyDoc(prev.docKey, docKey);
    }

    const memento = this.historyRing.get(docKey);
    const cached = this.docs.get(docKey) ?? (memento ? this.restoreMemento(docKey, memento) : null);
    if (cached && !this.documentLeases.has(docKey)) {
      // A lease is the only authority that may serve cached bytes: after a
      // destroy/re-attach the baseline is gone, so re-read rather than blind-save.
      this.docs.delete(docKey);
    }
    if (cached && this.documentLeases.has(docKey)) {
      if (memento) this.historyRing.delete(docKey);
      // LRU: keep the active document newest.
      this.docs.delete(docKey);
      this.cacheDoc(docKey, cached);
      view.setState(cached);
      this.appliedDoc = { tabId: t.id, docKey };
      this.applyTabViewState(t);
      this.cacheDoc(docKey, view.state);
      benchTrace.mark("view.setState done");
      queueDocStats(this.services, this.leafId, () => cached.doc.toString());
      this.applySelectionStats(cached);
      const conflicted = this.hasConflict(docKey);
      this.onConflictChange?.(conflicted);
      this.io.setSaveStatus(
        conflicted ? "conflict" : this.dirtyDocs.has(docKey) ? "unsaved" : "saved",
      );
      this.onDocumentReady?.(t.path);
      setTimeout(() => this.services.emitLifecycleEvent?.("workspace:active-note-changed", {
        path: t.path,
        title: t.title,
      }), 0);
      if (t.line) this.revealLine(t.line);
      this.revealSubpathOnce(t);
      if (t.focusOnOpen) this.focusBody(view.state.selection.main.head);
      return;
    }

    const liveText = getEditorControllerRegistry()?.getLatestDocText(t.path, this.leafId);
    const isLiveDirty = getEditorControllerRegistry()?.isPathDirty(t.path) ?? false;
    if (liveText === undefined) this.onConflictChange?.(this.hasConflict(docKey));
    this.io.setSaveStatus(isLiveDirty ? "unsaved" : "saved");
    try {
      // Boot race: the parse runs synchronously inside EditorState.create
      // (an empty doc parses to null). Awaiting the WASM load first means no
      // frontmatter note ever renders in the dim fallback before its panel.
      const readPromise =
        liveText !== undefined
          ? Promise.resolve({
              content: liveText,
              rev: this.documentLeases.lease(docKey)?.revision() ?? undefined,
              viewState: undefined,
            })
          : readNotePayload(this.io, docKey);
      const [diskPayload] = await Promise.all([readPromise, initFrontmatterWasm()]);
      const text = liveText ?? diskPayload.content;
      benchTrace.mark("readFile+wasm done");
      // The user may have switched tabs (or navigated this tab to another
      // document) while loading — only apply if this tab still names THIS
      // document. Comparing the epoch, not the id: a history repoint keeps the
      // id, so an id-only guard lets a slow read for the previous document
      // land after the newer one and clobber it.
      // Monotonic cancellation: if a newer showTab was initiated while loading,
      // or the tab/epoch changed, immediately abort before parsing EditorState.
      if (
        token !== this.loadToken ||
        this.currentTab?.id !== t.id ||
        (this.currentTab.docEpoch ?? 0) !== (t.docEpoch ?? 0)
      ) {
        return;
      }
      // One lease per open document; a sibling pane's existing lease wins.
      this.documentLeases.acquire(docKey, {
        doc: text,
        rev: diskPayload.rev ?? null,
      });
      if (liveText === undefined) {
        this.saveCas.setSavedText(docKey, diskPayload.content);
      } else {
        const inherited = findSiblingSavedFingerprint(docKey, this.leafId);
        if (inherited !== undefined) this.saveCas.setSavedFingerprint(docKey, inherited);
      }
      const effectiveViewState = t.viewState ?? diskPayload.viewState;
      const doc = Text.of(text.split(/\r\n?|\n/));
      const validated = EditorViewStateAdapter.sanitize(
        doc,
        effectiveViewState,
      );
      let state = EditorState.create({
        doc,
        selection:
          !t.line && !t.subpath
            ? EditorSelection.single(
                validated.selection.anchor,
                validated.selection.head,
              )
            : undefined,
        extensions: this.extensions,
      });
      state = EditorViewStateAdapter.preapplyFolds(state, validated.folds);
      benchTrace.mark("EditorState.create done");
      this.cacheDoc(docKey, state);
      if (isLiveDirty) this.dirtyDocs.add(docKey);
      view.setState(state);
      this.appliedDoc = { tabId: t.id, docKey };
      this.applyTabViewState(t, diskPayload.viewState);
      benchTrace.mark("view.setState done");
      queueDocStats(this.services, this.leafId, text);
      this.applySelectionStats(state);
      benchTrace.mark("showTab ready");
      this.onDocumentReady?.(t.path);
      // Notify active note changed after the note is loaded and ready
      setTimeout(() => this.services.emitLifecycleEvent?.("workspace:active-note-changed", {
        path: t.path,
        title: t.title,
      }), 0);
      if (t.line) this.revealLine(t.line);
      this.revealSubpathOnce(t);
    } catch (err) {
      if (token !== this.loadToken) return;
      this.mentionLinks.cancel(t.path);
      console.error(`[EditorView] open_file failed for ${t.path}:`, err);
      this.io.setStatus(`Open error: ${String(err)}`); this.onDocumentLoadError?.(t.path);
    }
  }

  /** Move a document's cache entry when the same document changes path
   *  (rename/move). The one place allowed to relabel a cache key. */
  private rekeyDoc(from: string, to: string): void {
    this.docAliases.set(from, to);
    // The authority owns the per-path entry; this pane's lease follows it.
    this.documentLeases.rekey(from, to);
    const state = this.docs.get(from);
    if (state) {
      this.docs.delete(from);
      this.cacheDoc(to, state);
    }
    if (this.dirtyDocs.delete(from)) this.dirtyDocs.add(to);
    this.saveCas.rekey(from, to);
    const rev = this.docRev.get(from);
    if (rev !== undefined) {
      this.docRev.delete(from);
      this.docRev.set(to, rev);
    }
    const folds = this.foldRef.get(from);
    if (folds) {
      this.foldRef.delete(from);
      this.foldRef.set(to, folds);
    }
    this.propertiesCollapse.rename(from, to);
    this.mentionLinks.rekey(from, to);
    if (this.appliedDoc?.docKey === from) {
      this.appliedDoc = { ...this.appliedDoc, docKey: to };
    }
    if (this.pendingSave?.docKey === from) {
      this.pendingSave = { ...this.pendingSave, docKey: to };
    }
    for (const id of this.tabsForDoc(to))
      this.services.markTabDirty(id, this.dirtyDocs.has(to));
  }

  /** Apply tab-scoped view state to the live view. Never touches `docs`: the
   *  document is already the right one, only the presentation differs per tab. */
  private applyTabViewState(t: ViewTabInfo, fallbackViewState?: unknown) {
    const view = this.view;
    if (!view) return;
    const rawViewState = t.viewState ?? fallbackViewState;
    const validated =
      rawViewState &&
      typeof rawViewState === "object" &&
      "type" in rawViewState &&
      rawViewState.type === "markdown"
        ? EditorViewStateAdapter.sanitize(view.state.doc, rawViewState)
        : null;

    // Seed the per-document authorities BEFORE restoring. showTab pre-applied
    // the memento folds; without this seed `restoreFolds` saw no entry and
    // unfolded them again on first open.
    if (validated) {
      // A sibling tab's memento predates the live per-document state, so it
      // cannot overwrite folds or Properties collapse already in memory.
      if (validated.folds && !this.foldRef.has(t.path)) {
        this.foldRef.set(t.path, validated.folds);
      }
      if (!this.propertiesCollapse.has(t.path)) {
        this.propertiesCollapse.set(t.path, validated.propertiesCollapsed);
      }
    }
    // `view.setState` mounts the frontmatter widget while `appliedDoc` still
    // names the outgoing document, so its first paint can inherit the previous
    // tab's collapse. Correct it even when this tab has no saved view state.
    this.propertiesCollapse.applyDom(
      view.contentDOM,
      this.propertiesCollapse.isCollapsed(t.path),
    );

    this.mentionLinks.apply(t.path);
    this.setTabMode(t.viewMode ?? "edit");
    this.restoreFolds(t.path);
    const memScroll = this.scrollRef.get(t.id);
    if (typeof memScroll === "number") {
      EditorViewStateAdapter.restoreScrollTop(view, memScroll);
    } else if (validated) {
      EditorViewStateAdapter.restoreScroll(view, validated.scroll);
    } else {
      EditorViewStateAdapter.restoreScrollTop(view, 0);
    }
  }

  /** Reveal a 1-based line in the active editor (search jump-to-line). */
  revealLine(line: number) {
    const view = this.view;
    if (!view) return;
    const total = view.state.doc.lines;
    if (total === 0) return;
    const target = view.state.doc.line(Math.max(1, Math.min(line, total)));
    view.dispatch({
      selection: { anchor: target.from },
      effects: EditorView.scrollIntoView(target.from, { y: "center" }),
    });
  }

  scheduleSave() {
    clearTimeout(this.saveTimer);
    const t = this.currentTab;
    if (!t) return;
    // Capture the DOCUMENT now, not when the timer fires. A repoint (history
    // back/forward, rename) swaps `currentTab` under the pending timer; reading
    // it inside the callback would save the outgoing document's text to the
    // incoming document's path.
    const target = { tabId: t.id, docKey: t.path };
    this.pendingSave = target;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      if (this.pendingSave === target) this.pendingSave = null;
      void this.saveDocument(target);
    }, AUTOSAVE_DEBOUNCE_MS);
  }

  /** True while this pane is still showing the captured document in that tab. */
  private isShowing(target: { tabId: string; docKey: string }): boolean {
    const t = this.currentTab;
    return t?.id === target.tabId && t.path === target.docKey;
  }

  /** Persist a captured document (see scheduleSave). While it is still the
   *  active one, route through the registry so multi-pane saves coalesce; once
   *  the pane has repointed away, registry path-routing cannot find the owner,
   *  so write directly from this pane's document cache. */
  private async saveDocument(target: { tabId: string; docKey: string }) {
    if (
      this.isShowing(target) &&
      this.leafId &&
      getEditorControllerRegistry()?.has(this.leafId)
    ) {
      await getEditorControllerRegistry()?.savePath(target.docKey, this.leafId);
      return;
    }
    await this.executeSave(target.docKey);
  }

  /**
   * Persist the document a tab names. Path resolution is by DOCUMENT: history
   * navigation repoints the tab at another document, so only the document
   * cache knows which bytes this view holds.
   */
  async saveTab(tabId: string) {
    const docKey = this.docKeyForTab(tabId);
    if (!docKey) return;
    if (this.leafId && getEditorControllerRegistry()?.has(this.leafId)) {
      await getEditorControllerRegistry()?.savePath(docKey, this.leafId);
    } else {
      await this.executeSave(docKey);
    }
  }

  private casSaveContext(): CasSaveContext {
    return createCasSaveContext({
      leafId: this.leafId,
      io: this.io,
      tracker: this.saveCas,
      docTarget: (path) => {
        const showing = this.appliedDoc?.docKey === path;
        const state = (showing ? this.view?.state : undefined) ?? this.docs.get(path);
        if (!state) return null;
        return { showing, isActive: showing && this.currentTab?.path === path, state, view: this.view };
      },
      cacheDoc: (path, state) => this.cacheDoc(path, state),
      cachedState: (path) => this.docs.get(path),
      deleteCachedDoc: (path) => this.docs.delete(path),
      isDirty: (path) => this.dirtyDocs.has(path),
      cancelScheduledSave: (path) => this.cancelScheduledSave(path),
      markDirty: (path) => {
        this.dirtyDocs.add(path);
        this.projectDirty(path);
      },
      clearDirtyAfterResolution: (path, isActive, emitNoteSaved) =>
        this.clearDirtyAfterResolution(path, isActive, emitNoteSaved),
      onConflictChange: this.onConflictChange,
      lease: (path) => this.documentLeases.lease(path),
      takeWritten: (path) => this.documentLeases.takeWritten(path),
      rebase: (path, doc, rev) => this.documentLeases.lease(path)?.rebase(doc, rev),
      read: (path) => readNotePayload(this.io, path),
    });
  }

  private clearDirtyAfterResolution(
    path: string,
    isActive: boolean,
    emitNoteSaved: boolean,
  ): void {
    this.dirtyDocs.delete(path);
    this.projectDirty(path);
    this.docAliases.delete(path);
    if (this.pendingSave?.docKey === path) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
      this.pendingSave = null;
    }
    if (this.leafId && getEditorControllerRegistry()?.has(this.leafId)) {
      getEditorControllerRegistry()?.cancelScheduledSave(path);
    }
    if (emitNoteSaved) this.services.emitLifecycleEvent?.("workspace:note-saved", { path });
    if (isActive) this.io.setSaveStatus("saved");
    getEditorControllerRegistry()?.notifySaved(path);
  }

  async executeSave(path: string, options?: { force?: boolean }): Promise<void> {
    await runCasSave(this.casSaveContext(), path, options);
  }

  async keepMine(tabId: string): Promise<void> {
    const docKey = this.docKeyForTab(tabId);
    if (!docKey) return;
    this.cancelScheduledSave(docKey);
    await this.executeSave(docKey, { force: true });
  }

  async saveConflictCopy(tabId: string): Promise<SaveConflictCopyResult | null> {
    const docKey = this.docKeyForTab(tabId);
    return docKey ? runSaveConflictCopy(this.casSaveContext(), docKey) : null;
  }

  getBaselineRev = (path: string): string | undefined =>
    this.documentLeases.lease(path)?.revision() ?? undefined;
  /** Own-save echo: advance the shared baseline to a verified disk revision. */
  syncBaselineRev = (path: string, rev: string): void => {
    const lease = this.documentLeases.lease(path);
    if (lease) lease.rebase(this.documentLeases.documentText(path) ?? "", rev);
  };
  getSavedFingerprint = (path: string): string | undefined =>
    this.saveCas.getSavedFingerprint(path);
  syncSavedFingerprint = (path: string, fingerprint: string): void =>
    this.saveCas.setSavedFingerprint(path, fingerprint);
  hasConflict = (path: string): boolean => {
    const state = this.documentLeases.state(path);
    return state === "conflict" || state === "deleted";
  };

  setConflictState(path: string, conflicted: boolean, statusMessage?: string): void {
    if (conflicted) this.dirtyDocs.add(path);
    this.projectDirty(path);
    if (this.currentTab?.path === path) {
      this.onConflictChange?.(conflicted);
      this.io.setSaveStatus(conflicted ? "conflict" : this.dirtyDocs.has(path) ? "unsaved" : "saved");
      if (statusMessage !== undefined) this.io.setStatus(statusMessage);
    }
  }

  /** Save the document a tab names, only if it has unsaved edits. */
  flushIfDirty(tabId: string) {
    const docKey = this.docKeyForTab(tabId);
    if (!docKey || !this.dirtyDocs.has(docKey)) return;
    const lease = this.documentLeases.lease(docKey);
    if (lease) {
      void lease.flush().catch((error) => {
        if (!isDocumentConflictError(error)) console.error(error);
      });
      return;
    }
    if (this.leafId && getEditorControllerRegistry()?.has(this.leafId)) {
      void getEditorControllerRegistry()?.flushPathIfDirty(docKey, this.leafId);
    } else {
      void this.executeSave(docKey);
    }
  }
  /** Cancel the pending debounced save for ONE document (a manual save just
   *  wrote it, so re-firing would only repeat bytes). Never touches other
   *  documents' timers. */
  cancelScheduledSave(path?: string) {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    this.pendingSave = null;
    if (path && this.leafId && getEditorControllerRegistry()?.has(this.leafId)) {
      getEditorControllerRegistry()?.cancelScheduledSave(path);
    }
  }

  /** Path-only buffer invalidation: embeds pull live text on the next frame. */
  invalidateBufferPath(path: string): void {
    scheduleBufferInvalidation(this.view, path);
  }

  applyRemoteChanges(path: string, changes: ChangeSet): void {
    if (this.appliedDoc?.docKey === path && this.view) {
      this.view.dispatch({
        changes,
        annotations: [
          Transaction.remote.of(true),
          Transaction.addToHistory.of(false),
        ],
      });
    }

    // Mirror into the cached document. Keyed by DOCUMENT: iterating tabs would
    // apply the same ChangeSet once per tab pointing at one document and
    // duplicate the insertion.
    if (this.appliedDoc?.docKey !== path) {
      const cached = this.docs.get(path);
      if (cached) {
        try {
          const tr = cached.update({
            changes,
            annotations: [
              Transaction.remote.of(true),
              Transaction.addToHistory.of(false),
            ],
          });
          this.cacheDoc(path, tr.state);
        } catch {
          // Version drift or length mismatch: evict so activation reloads cleanly
          this.docs.delete(path);
        }
      }
    }
    const doc = this.appliedDoc?.docKey === path ? this.view?.state.doc : this.docs.get(path)?.doc;
    if (doc && this.documentLeases.has(path) && !this.reconcileDirtyWithSaved(path, doc)) {
      this.dirtyDocs.add(path);
      this.projectDirty(path);
    }
  }

  markPathSaved(path: string): void {
    this.dirtyDocs.delete(path);
    this.projectDirty(path);
  }

  markPathDirty(path: string): void {
    this.dirtyDocs.add(path);
    this.projectDirty(path);
  }

  isPathDirty(path: string): boolean {
    return this.dirtyDocs.has(path);
  }

  /** Document the view is rendering right now (may lag the store during a
   *  repoint swap — callers that route work BY DOCUMENT want this). */
  getAppliedDocPath(): string | null {
    return this.appliedDoc?.docKey ?? null;
  }

  /** Documents this pane still has unsaved edits for (quit guard). */
  getDirtyDocPaths(): string[] {
    return [...this.dirtyDocs];
  }

  /** Former path -> current path, for documents re-keyed by a rename. An
   *  in-flight save captured the OLD key; this is how it finds the document
   *  again. Bounded by renames per session. */
  private docAliases = new Map<string, string>();

  /** Current key for a document that may have been re-keyed by a rename. */
  resolveDocKey(path: string): string {
    return this.docAliases.get(path) ?? path;
  }

  /** Edit counter for a document (see `docRev`). */
  getDocRevision(path: string): number {
    return this.docRev.get(path) ?? 0;
  }

  /** Re-key a document's cache entry for a rename/move. Called by the rename
   *  path BEFORE the store repoints tabs, so prune cannot see the old key as
   *  closed and drop the document. */
  renameDoc(from: string, to: string): void {
    this.rekeyDoc(from, to);
  }

  hasDocForPath(path: string): boolean {
    return this.docs.has(path) || this.appliedDoc?.docKey === path;
  }

  /**
   * Drop a clean cached document after an external write, so the next
   * activation re-reads instead of serving bytes that no longer match the
   * file. Dirty documents are deliberately kept: the conflict banner owns that
   * decision, and silently discarding them would lose edits.
   */
  invalidateDocumentPath(path: string): void {
    if (this.appliedDoc?.docKey === path || this.dirtyDocs.has(path)) return;
    this.docs.delete(path);
  }

  getLoadedDocTextForPath(path: string): string | undefined {
    if (this.appliedDoc?.docKey === path && this.view) {
      return this.view.state.doc.toString();
    }
    return this.docs.get(path)?.doc.toString() ?? this.bodyCache.get(path);
  }

  /**
   * Reload the active tab from disk, discarding local edits ("Discard"
   * conflict path). The event that triggered the banner read the file
   * already, but we re-read here so the state always reflects the latest
   * disk content, not a snapshot.
   */
  async reloadActiveFromDisk() {
    await runReloadActiveFromDisk(
      this.casSaveContext(),
      this.currentTab,
      this.view,
      this.extensions,
      (tabId, path) => Boolean(this.view && this.currentTab?.id === tabId && this.currentTab.path === path),
      (tabId, docKey) => { this.appliedDoc = { tabId, docKey }; },
      (path) => this.mentionLinks.apply(path),
      () => this.onDocumentReady?.(this.currentTab?.path ?? ""),
    );
  }

  /**
   * Forget documents this pane no longer has open, flushing dirty ones first,
   * then cap the cache. Keyed by document, so prune cannot express an opinion
   * about identity: a document is kept iff some open tab names it.
   */
  async prune(): Promise<void> {
    const openPaths = this.services.getOpenTabPaths();
    // Snapshot the keys: the loop awaits a save, and a save can add or move
    // entries in `docs` while we iterate.
    for (const docKey of Array.from(this.docs.keys())) {
      if (openPaths.has(docKey)) continue;
      if (this.dirtyDocs.has(docKey)) {
        // Through the registry: two prunes (rapid tab closes) would otherwise
        // write the same document twice concurrently.
        if (this.leafId && getEditorControllerRegistry()?.has(this.leafId)) {
          await getEditorControllerRegistry()?.savePath(docKey, this.leafId);
        } else {
          await this.executeSave(docKey);
        }
        // The save failed: KEEP the document and its dirty flag. Deleting them
        // here would discard the only copy of the user's edits.
        if (this.dirtyDocs.has(docKey)) continue;
      }
      await this.documentLeases.release(docKey);
      this.docs.delete(docKey);
      this.docRev.delete(docKey);
      this.saveCas.delete(docKey);
    }
    evictLruDocs(
      { docs: this.docs, dirty: this.dirtyDocs },
      this.appliedDoc?.docKey ?? null,
      HOT_STATE_LIMIT,
      (key, state) => this.dehydrate(key, state),
    );
    this.pruneTabScopedState();
  }

  /** Drop per-tab view state for tabs this pane no longer has open. */
  private pruneTabScopedState(): void {
    const openIds = this.services.getOpenTabIds();
    for (const map of [
      this.scrollRef,
      this.sourceModeRef,
      this.consumedSubpathRef,
      this.tabMetaRef,
    ]) {
      for (const id of map.keys()) {
        if (!openIds.has(id)) map.delete(id);
      }
    }
  }

  /**
   * Apply editor settings to every state this controller owns — the live view
   * and each cached tab state. Reconfiguring only the live view would leave
   * every other open tab on the old tab size / line-number setting until it is
   * recreated.
   */
  private applyEditorSettings(settings: EditorSettings) {
    const prev = this.editorSettings;
    const editorChanged =
      prev.tabSize !== settings.tabSize ||
      prev.autoPairBrackets !== settings.autoPairBrackets ||
      prev.showLineNumbers !== settings.showLineNumbers ||
      prev.readableLineLength !== settings.readableLineLength ||
      prev.showFloatingToolbar !== settings.showFloatingToolbar ||
      prev.showInsertPlaceholder !== settings.showInsertPlaceholder ||
      prev.spellcheck !== settings.spellcheck;
    const foldChanged =
      prev.foldHeading !== settings.foldHeading ||
      prev.foldIndent !== settings.foldIndent;
    if (!editorChanged && !foldChanged) return;

    this.editorSettings = settings;
    if (editorChanged || foldChanged) this.rebuildExtensions();

    const editorEffects = editorChanged
      ? [
          editorSettingsCompartment.reconfigure(
            editorSettingsExtensions(settings),
          ),
        ]
      : [];
    const foldEffects = foldChanged
      ? [foldSettingsCompartment.reconfigure(foldSettingsConfig(settings))]
      : [];

    if (this.view) {
      const effects = [
        ...(editorChanged && this.currentMode === "edit" ? editorEffects : []),
        ...foldEffects,
        ...(foldChanged ? unfoldDisabledFolds(this.view.state, settings) : []),
      ];
      if (effects.length > 0) this.view.dispatch({ effects });
    }

    for (const [docKey, state] of this.docs) {
      // The rendered document's cache is a snapshot from its last show; the
      // live view is the source of truth after the dispatch above.
      if (docKey === this.appliedDoc?.docKey && this.view) {
        this.docs.set(docKey, this.view.state);
        continue;
      }
      const effects = [
        ...editorEffects,
        ...foldEffects,
        ...(foldChanged ? unfoldDisabledFolds(state, settings) : []),
      ];
      if (effects.length > 0) {
        this.docs.set(docKey, state.update({ effects }).state);
      }
    }
    evictLruDocs(
      this.caches(),
      this.appliedDoc?.docKey ?? null,
      HOT_STATE_LIMIT,
      (key, state) => this.dehydrate(key, state),
    );
  }

  /** Release the view and timers (unmount). */
  destroy() {
    this.workingCopyRegistration.dispose();
    this.foldPersistScheduler?.cancel();
    this.hoverPopoverManager.dismiss();
    this.mentionLinks.cancelAll();
    this.pluginUnsubscribe?.();
    this.settingsUnsubscribe?.();
    this.cancelScheduledSave(this.appliedDoc?.docKey ?? this.currentTab?.path);
    this.statsScheduler.dispose();
    this.selectionStatsScheduler.dispose();
    // Unmount: every lease flushes under CAS and unregisters.
    this.documentLeases.dispose();
    if (this.view) cancelSubpathReveal(this.view);
    this.view?.destroy();
    this.view = this.appliedDoc = null;
  }
}
