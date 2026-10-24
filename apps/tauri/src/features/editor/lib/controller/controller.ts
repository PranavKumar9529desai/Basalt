import {
  Compartment,
  EditorState,
  Transaction,
  type ChangeSet,
  type Extension,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  DEFAULT_EDITOR_SETTINGS,
  editorSettingsCompartment,
  editorSettingsExtensions,
  type EditorExtensionGroups,
  type EditorSettings,
  buildPluginExtensions,
  captureFoldInfo,
  collectNoteOutline,
  findSubpathOffset,
  foldEffectsFor,
  renderModeFacet,
  contextMenuExtension,
  createEditorExtensionGroups,
  parsePluginExtension,
  readingExtensions,
  readingModeExtras,
  requestPreviewRebuild,
} from "@workspace/editor";
import { installPluginRuntime } from "../pluginRuntime";
import { useKeybindingService } from "@workspace/keybindings";
import type { ViewServices, ViewTabInfo } from "@workspace/views";
import type { FoldInfo } from "@workspace/editor";
import { pruneClosedTabCaches, evictLruStates } from "../../lib/pruneCache";
import { editFrontmatter, initFrontmatterWasm } from "../../lib/frontmatter";
import { AUTOSAVE_DEBOUNCE_MS } from "../../lib/saveManager";
import { openExternalUrl, openLinkedNote } from "./linkFetch";
import { createDocChangedListener } from "./viewEvents";
import { showPasteAsPicker } from "../../lib/pasteAsPicker";
import type { NoteIO, EditorControllerOptions } from "./types";
import { useActiveNoteStore } from "../../store/activeNote";
import { computeSelectionStats } from "../selectionStats";
import { noteOpenTrace } from "@workspace/editor/note-open-trace";
import { editorControllerRegistry } from "../registry";

interface PendingMentionLink {
  line: number;
  startColumn?: number;
  endColumn?: number;
  matchText: string;
  target: string;
  resolve: (linked: boolean) => void;
}

// Install the plugin-extension runtime as soon as the (lazy) editor chunk
// evaluates — shared/useLeafServices reads it synchronously and is the only
// consumer (constructor + compartment reconfigure).
installPluginRuntime({ parsePluginExtension, buildPluginExtensions });

/**
 * Single owner of the EditorView and the per-tab caching layer.
 *
 * Why caches, and why a class:
 * - Tabs must survive switches with undo history, cursor, and scroll intact.
 *   That state is deliberately kept OUT of React — the document lives in CM
 *   and typing must never re-render the leaf (the 16ms latency budget).
 * - The per-tab `EditorState` cache is a Map keyed by tab id. Dropping closed
 *   tabs' entries prevents closed documents (full text + undo history) from
 *   lingering until a remount; dirty ones are flush-saved first so a forced
 *   close never loses edits.
 * - Saves always read the cache's current state, never a stale snapshot, so
 *   a save can't "succeed" while persisting pre-edit content.
 *
 * The extension list is built exactly once, here in the constructor. Every
 * state the controller creates afterwards (initial, per-tab, conflict reload)
 * MUST reuse these exact extensions — CM rethrows when a view's state was
 * created with a different extension set, so this is an invariant, not a
 * preference.
 */
export class EditorController {
  /** Empty-doc state for Host's one-time mount. */
  readonly initialState: EditorState;
  readonly services: ViewServices;
  readonly io: NoteIO;
  readonly keybindingService: ReturnType<typeof useKeybindingService>;
  readonly onTabChanged?: () => void;
  onDocumentReady?: () => void;
  readonly paneId?: string;

  private view: EditorView | null = null;
  private currentTab: ViewTabInfo | null;
  private statesRef: Map<string, EditorState> = new Map();
  private tabMetaRef = new Map<
    string,
    { path: string; name: string; historyIndex?: number }
  >();
  private scrollRef = new Map<string, number>();
  private dirtyRef = new Set<string>();
  private pendingMentionLinks = new Map<string, PendingMentionLink[]>();
  private saveTimer: number | NodeJS.Timeout | undefined;
  private statsTimer: number | NodeJS.Timeout | undefined;
  private selectionTimer: number | NodeJS.Timeout | undefined;
  private selectionStatsTimer: NodeJS.Timeout | undefined;
  private modeCompartment = new Compartment();
  private pluginCompartment = new Compartment();
  private pluginUnsubscribe?: () => void;
  private settingsUnsubscribe?: () => void;
  private editorSettings: EditorSettings;
  /** Per-tab raw-source mode (command-only; never a topbar view mode). */
  private sourceModeRef = new Map<string, boolean>();
  private consumedSubpathRef = new Map<string, string>();
  private readonly setContextMenuState: EditorControllerOptions["setContextMenuState"];
  private readonly onTableCursorChange?: EditorControllerOptions["onTableCursorChange"];
  /** Folded line ranges per tab, in memory only (Obsidian persists per file;
   *  this is the per-open-tab version). */
  private foldRef = new Map<string, FoldInfo>();
  private currentMode: "edit" | "reading" = "edit";
  private extensions: Extension[];

  constructor(options: EditorControllerOptions) {
    this.paneId = options.paneId;
    this.io = options.io;
    this.services = options.services;
    this.keybindingService = options.keybindingService;
    this.currentTab = options.currentTab;
    this.onDocumentReady = options.onDocumentReady;
    this.setContextMenuState = options.setContextMenuState;
    this.onTableCursorChange = options.onTableCursorChange;
    this.editorSettings =
      options.services.getEditorSettings?.() ?? DEFAULT_EDITOR_SETTINGS;

    const updateListener = createDocChangedListener({
      getCurrentTab: () => this.currentTab,
      onEdit: (tabId, state, isRemote, changes) => {
        // Sync the per-tab cache with the edited state. Saves read from the
        // cache — without this they'd write against the pre-edit doc (save
        // "succeeds" but persists stale content).
        this.statesRef.set(tabId, state);
        const wasDirty = this.dirtyRef.has(tabId);
        if (!wasDirty) {
          this.dirtyRef.add(tabId);
          this.services.markTabDirty(tabId, true);
          this.io.setSaveStatus("unsaved");
        }

        const activePath = this.currentTab?.path;
        if (!isRemote && activePath) {
          // Direct transaction forwarding to sibling views viewing the same note (ADR-066)
          editorControllerRegistry.broadcastChanges(
            activePath,
            changes,
            this.paneId,
          );
          if (!wasDirty) {
            editorControllerRegistry.notifyDirty(activePath, this.paneId);
          }
          if (
            this.paneId &&
            editorControllerRegistry.has(this.paneId)
          ) {
            editorControllerRegistry.scheduleSave(activePath, this.paneId);
          } else {
            this.scheduleSave();
          }
        }

        // Debounce word & character count updates (never per-keystroke in React)
        if (this.currentTab?.id === tabId) {
          clearTimeout(this.statsTimer);
          this.statsTimer = setTimeout(() => {
            this.statsTimer = undefined;
            useActiveNoteStore
              .getState()
              .setDocStats(computeSelectionStats(state.doc));
            this.applySelectionStats(state);
          }, 200);
        }
      },
      onSelectionChange: (state) => {
        const sel = state.selection.main;
        // Debounce selection change lifecycle events by 300ms.
        // Raw cursor movements must NEVER emit Tauri IPC on every keystroke or key-repeat.
        clearTimeout(this.selectionTimer);
        this.selectionTimer = setTimeout(() => {
          this.selectionTimer = undefined;
          this.services.emitLifecycleEvent?.("editor:selection-changed", {
            from: sel.from,
            to: sel.to,
            empty: sel.empty,
          });
        }, 300);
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
    ];
    const editExtensions: Extension[] = [
      ...groups.input,
      ...groups.suggestions,
      ...groups.links,
      ...groups.blockWidgets,
      contextMenuExtension(options.setContextMenuState),
    ];

    const pluginExtensions =
      (this.services.getPluginExtensions?.() as Extension[]) ?? [];

    this.extensions = [
      ...sharedExtensions,
      this.modeCompartment.of(editExtensions),
      this.pluginCompartment.of(pluginExtensions),
      updateListener,
    ];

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
    }).update({ effects: this.settingsEffects() }).state;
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
      onFetchLinks: this.io.onFetchLinks,
      onFetchTags: this.io.onFetchTags,
      onRenderPreview: (target, container) =>
        this.renderLinkPreview(target, container),
      onFetchNoteOutline: async (target) => {
        const resolved = target
          ? this.services.findLinkTarget(target)
          : null;
        const sameFile =
          !target || resolved?.path === this.currentTab?.path;
        const text = sameFile
          ? (this.view?.state.doc.toString() ?? null)
          : resolved?.type === "note" && resolved.path
            ? await this.io.readFile(resolved.path)
            : null;
        return text
          ? collectNoteOutline(text)
          : { headings: [], blocks: [] };
      },
      onOpenLink: this.handleOpenLink,
      onOpenTag: this.handleOpenTag,
      onPasteImage: this.io.onPasteImage,
      // Rich-paste policy (Files & links settings) applied at paste time via
      // the shell-provided seam — the feature never imports settings. The
      // extension owns the mode decision so an ambiguous paste can offer
      // BOTH flavors through the Paste-As chooser.
      onPasteHtml: this.io.onPasteHtml,
      getPasteMode: () =>
        this.services.getPastePolicy?.().defaultPasteMode ?? "smart",
      onAmbiguousPaste: (request, resolve) =>
        showPasteAsPicker(request, resolve),
      onPasteFile: this.io.onPasteFile,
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
      resolveAsset: this.services.resolveAsset,
      getDrawingSvg: this.services.getDrawingSvg,
      onTableCursorChange,
    });
  }

  handleOpenLink = (
    linkName: string,
    options?: { split?: boolean; subpath?: string },
  ) => {
    openLinkedNote(
      linkName,
      this.services,
      (status) => this.io.setStatus(status),
      options,
    );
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
  /** Open an external http(s) link in the system browser (Tauri opener plugin),
   * injected into the reading-mode link handler — never `window.open` in the
   * WebView. */
  openExternalLink = (url: string) => {
    openExternalUrl(url);
  };

  /** Set the live view (called once Host reports its EditorView). */
  setView(view: EditorView) {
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
              resolveAsset: this.services.resolveAsset,
              getDrawingSvg: this.services.getDrawingSvg,
              parseFrontmatter: this.io.parseFrontmatter,
            }),
          ),
        ],
      });
      requestPreviewRebuild(view);
    } else {
      // Revert to edit mode — rebuild edit extensions from the groups.
      view.dispatch({
        effects: [
          this.modeCompartment.reconfigure(this.editModeExtensions()),
        ],
      });
      requestPreviewRebuild(view);
    }
  }

  /**
   * Render a note preview into a hover tooltip body using the real reading
   * engine (ADR-022), mounted in a disposable EditorView. CodeMirror's
   * tooltip destroy hook is the sole lifecycle owner (the load checks
   * `disposed`/`isConnected` before mounting).
   */
  private renderLinkPreview(
    target: string,
    container: HTMLElement,
  ): () => void {
    let disposed = false;
    let view: EditorView | null = null;

    // CodeMirror calls the tooltip view's destroy() when the tooltip is
    // removed, so the tooltip itself is the lifecycle owner — no global DOM
    // observer needed.
    const dispose = () => {
      disposed = true;
      view?.destroy();
      view = null;
    };

    void (async () => {
      const resolved = this.services.findLinkTarget(target);
      if (!resolved || resolved.type !== "note") {
        container.textContent = "Note not found";
        return;
      }
      let text: string;
      try {
        text = await this.io.readFile(resolved.path);
      } catch {
        if (!disposed) container.textContent = "Preview unavailable";
        return;
      }
      if (disposed || !container.isConnected) return;
      const state = EditorState.create({
        doc: text,
        extensions: [
          readingExtensions({
            runQuery: this.io.runQuery,
            runTasksQuery: this.io.runTasksQuery,
            onOpenLink: this.handleOpenLink,
            onOpenTag: this.handleOpenTag,
            openExternalLink: this.openExternalLink,
            resolveAsset: this.services.resolveAsset,
            getDrawingSvg: this.services.getDrawingSvg,
            parseFrontmatter: this.io.parseFrontmatter,
          }),
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
        ],
      });
      view = new EditorView({ state, parent: container });
    })();

    return dispose;
  }

  /** Reveal a tab's subpath once; a later link to the same tab with a new
   *  subpath still reveals (the stored value differs). */
  private revealSubpathOnce(tab: ViewTabInfo): void {
    if (!tab.subpath) return;
    if (this.consumedSubpathRef.get(tab.id) === tab.subpath) return;
    this.consumedSubpathRef.set(tab.id, tab.subpath);
    this.revealSubpath(tab.subpath);
  }

  /** Scroll to and select a wiki-link subpath (`#Heading` / `#^block`). */
  private revealSubpath(subpath: string): void {
    if (!this.view) return;
    const offset = findSubpathOffset(this.view.state, subpath);
    if (offset === null) return;
    this.view.dispatch({
      selection: { anchor: offset },
      effects: EditorView.scrollIntoView(offset, { y: "start" }),
    });
  }

  /** Reapply a tab's captured fold ranges after its state is shown again. */
  private restoreFolds(path: string): void {
    const info = this.foldRef.get(path);
    if (!info || !this.view) return;
    const effects = foldEffectsFor(this.view.state, info);
    if (effects.length > 0) this.view.dispatch({ effects });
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

  /** Toggle raw source for the active tab. Reading mode always wins: source
   *  is a property of the editing surface, applied by reconfiguring the edit
   *  compartment (Obsidian's `editorLivePreviewField` toggle). */
  setSourceMode(enabled: boolean): void {
    const tab = this.currentTab;
    if (!tab) return;
    this.sourceModeRef.set(tab.id, enabled);

    const effects = this.modeCompartment.reconfigure(this.editModeExtensions());
    const cached = this.statesRef.get(tab.id);
    if (cached) {
      this.statesRef.set(tab.id, cached.update({ effects }).state);
    }
    if (this.currentMode === "edit" && this.view) {
      this.view.dispatch({ effects });
      requestPreviewRebuild(this.view);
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
      // Constructor-only in the initial list, but a source/mode reconfigure
      // rebuilds this array — dropping it would silently disable the context
      // menu until remount.
      contextMenuExtension(this.setContextMenuState),
      ...(this.isSourceMode() ? [renderModeFacet.of("source")] : []),
    ];
  }

  /** Settings reconfigure effect for this controller's current values. */
  private settingsEffects() {
    return editorSettingsCompartment.reconfigure(
      editorSettingsExtensions(this.editorSettings),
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
  private queueDocStats(text: string) {
    const update = () =>
      useActiveNoteStore.getState().setDocStats(computeSelectionStats(text));
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(update, { timeout: 500 });
    } else {
      setTimeout(update, 0);
    }
  }

  /** Refresh selection counts with a 20ms debounce (better-word-count parity)
   * so a dragged selection updates live without per-mousemove store writes. */
  private queueSelectionStats(state: EditorState) {
    clearTimeout(this.selectionStatsTimer);
    this.selectionStatsTimer = setTimeout(() => {
      this.selectionStatsTimer = undefined;
      this.applySelectionStats(state);
    }, 20);
  }

  /** Publish the live state's selection counts — null when the selection is
   * empty. Skips stale states: a tab switch (setState) can land while a
   * debounce is pending, and only the live document may write stats. */
  private applySelectionStats(state: EditorState) {
    if (this.view?.state !== state) return;
    const sel = state.selection.main;
    useActiveNoteStore
      .getState()
      .setSelectionStats(
        sel.empty
          ? null
          : computeSelectionStats(state.sliceDoc(sel.from, sel.to)),
      );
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
  focusBody = (anchor = 0) => {
    const view = this.view;
    if (!view) return;
    requestAnimationFrame(() => {
      view.dispatch({ selection: { anchor } });
      view.focus();
    });
  };

  /** Current active tab (normally passed by the component on changes). */
  setCurrentTab(tab: ViewTabInfo | null) {
    if (this.currentTab?.id !== tab?.id && this.currentTab && this.view) {
      this.statesRef.set(this.currentTab.id, this.view.state);
      this.foldRef.set(this.currentTab.path, captureFoldInfo(this.view.state));
    }
    this.currentTab = tab;
  }

  activeTab(): ViewTabInfo | null {
    return this.currentTab;
  }

  getDirtyIds(): Set<string> {
    return this.dirtyRef;
  }

  isDirty(tabId: string): boolean {
    return this.dirtyRef.has(tabId);
  }

  getCachedDocText(tabId: string): string {
    return this.statesRef.get(tabId)?.doc.toString() ?? "";
  }

  getTabDocText(tabId: string): string | null {
    const isActive = this.currentTab?.id === tabId;
    const state =
      (isActive ? this.view?.state : undefined) ?? this.statesRef.get(tabId);
    return state ? state.doc.toString() : null;
  }

  getTabPath(tabId: string): string | null {
    if (this.currentTab?.id === tabId) return this.currentTab.path;
    return this.tabMetaRef.get(tabId)?.path ?? null;
  }

  linkMention(
    path: string,
    line: number,
    matchText: string,
    target: string,
    startColumn?: number,
    endColumn?: number,
  ): Promise<boolean> {
    if (this.currentTab?.path === path && this.view) {
      return Promise.resolve(
        this.replaceMentionInView(
          path,
          line,
          matchText,
          target,
          startColumn,
          endColumn,
        ),
      );
    }
    const { promise, resolve } = Promise.withResolvers<boolean>();
    const queued = this.pendingMentionLinks.get(path) ?? [];
    queued.push({
      line,
      startColumn,
      endColumn,
      matchText,
      target,
      resolve,
    });
    this.pendingMentionLinks.set(path, queued);
    return promise;
  }

  private replaceMentionInView(
    path: string,
    line: number,
    matchText: string,
    target: string,
    startColumn?: number,
    endColumn?: number,
  ): boolean {
    const view = this.view;
    if (
      !view ||
      this.currentTab?.path !== path ||
      line < 1 ||
      line > view.state.doc.lines
    ) {
      return false;
    }
    const sourceLine = view.state.doc.line(line);
    let from: number;
    let to: number;
    if (
      typeof startColumn === "number" &&
      typeof endColumn === "number" &&
      startColumn <= endColumn &&
      endColumn <= sourceLine.length
    ) {
      from = sourceLine.from + startColumn;
      to = sourceLine.from + endColumn;
    } else {
      const matchAt = sourceLine.text.indexOf(matchText);
      if (matchAt < 0) return false;
      from = sourceLine.from + matchAt;
      to = from + matchText.length;
    }
    view.dispatch({
      changes: {
        from,
        to,
        insert: `[[${target}|${matchText}]]`,
      },
    });
    return true;
  }

  private applyPendingMentionLinks(path: string): void {
    const queued = this.pendingMentionLinks.get(path);
    if (!queued) return;
    this.pendingMentionLinks.delete(path);
    for (const edit of queued) {
      edit.resolve(
        this.replaceMentionInView(
          path,
          edit.line,
          edit.matchText,
          edit.target,
          edit.startColumn,
          edit.endColumn,
        ),
      );
    }
  }
  reloadTabContent(path: string) {
    if (this.currentTab?.path === path && this.view) {
      const tabId = this.currentTab.id;
      void this.io
        .readFile(path)
        .then((text) => {
          if (!this.view || this.currentTab?.path !== path) return;
          if (this.view.state.doc.toString() !== text) {
            this.view.dispatch({
              changes: { from: 0, to: this.view.state.doc.length, insert: text },
              annotations: [
                Transaction.remote.of(true),
                Transaction.addToHistory.of(false),
              ],
            });
            this.statesRef.set(tabId, this.view.state);
          }
          this.dirtyRef.delete(tabId);
          this.services.markTabDirty(tabId, false);
          this.io.setSaveStatus("saved");
          this.cancelScheduledSave();
        })
        .catch((err) => {
          console.error("[EditorController] reloadTabContent failed:", err);
        });
    } else {
      for (const [id, meta] of this.tabMetaRef.entries()) {
        if (meta.path === path) {
          this.discardCachedState(id);
          this.dirtyRef.delete(id);
          this.services.markTabDirty(id, false);
        }
      }
    }
  }

  /** Drop a tab's cached editor state so its next open performs a real cold
   *  read. Closures between reps don't prune the fixture tab's cache (the
   *  note-open bench relies on this to force every rep to cold-open). */
  discardCachedState(tabId: string) {
    this.statesRef.delete(tabId);
  }

  /**
   * Switch the active document. Displays the cached state when the tab was
   * seen before (restoring its scroll offset); otherwise reads the file from
   * disk and builds a fresh state. This is a swap via `view.setState()`,
   * never a remount.
   *
   * In-place path repoints (stable tab id) arrive two ways:
   * - history back/forward — the same tab now names a DIFFERENT document
   * - rename/move — the same document, new path
   * The id-keyed doc cache must be dropped for the first but survive the
   * second (undo history, cursor and dirty state persist through rename).
   * The `historyIndex` delta discriminates: content comparison would misfire
   * on a dirty rename (disk != in-memory doc yet it IS the same document).
   */
  async showTab(t: ViewTabInfo) {
    if (t.path.startsWith("view://")) return;
    noteOpenTrace.mark("showTab-start");
    const view = this.view;
    if (!view) return;

    const prevMeta = this.tabMetaRef.get(t.id);
    this.tabMetaRef.set(t.id, {
      path: t.path,
      name: t.title,
      historyIndex: t.historyIndex,
    });

    const cached = this.statesRef.get(t.id);
    if (cached) {
      const isHistorySwap =
        prevMeta !== undefined &&
        prevMeta.path !== t.path &&
        prevMeta.historyIndex !== t.historyIndex;
      if (isHistorySwap) {
        // Flush the outgoing doc's edits to ITS path: saveTab() reads the
        // currentTab metadata, which is already the incoming tab here, and
        // the outgoing doc's only memory slot is about to be repointed.
        if (this.dirtyRef.has(t.id)) {
          await this.flushToPath(t.id, prevMeta.path);
        }
        this.statesRef.delete(t.id);
        this.scrollRef.delete(t.id);
        // fall through to the cold-read path for the new document
      } else {
        // Re-insert to keep active tab at the end of the LRU map
        this.statesRef.delete(t.id);
        this.statesRef.set(t.id, cached);
        view.setState(cached);
        this.applyPendingMentionLinks(t.path);
        this.setTabMode(t.viewMode ?? "edit");
        this.restoreFolds(t.path);
        this.queueDocStats(cached.doc.toString());
        this.applySelectionStats(cached);
        view.scrollDOM.scrollTop = this.scrollRef.get(t.id) ?? 0;
        this.io.setSaveStatus(this.isDirty(t.id) ? "unsaved" : "saved");
        this.onDocumentReady?.();
        this.services.emitLifecycleEvent?.("workspace:active-note-changed", {
          path: t.path,
          title: t.title,
        });
        if (t.line) this.revealLine(t.line);
        this.revealSubpathOnce(t);
        if (t.focusOnOpen) this.focusBody(view.state.selection.main.head);
        return;
      }
    }

    const liveText = editorControllerRegistry.getLatestDocText(
      t.path,
      this.paneId,
    );
    const isLiveDirty = editorControllerRegistry.isPathDirty(t.path);

    this.io.setSaveStatus(isLiveDirty ? "unsaved" : "saved");
    try {
      // Boot race: the parse runs synchronously inside EditorState.create
      // (an empty doc parses to null). Awaiting the WASM load first means no
      // frontmatter note ever renders in the dim fallback before its panel.
      const [diskText] = await Promise.all([
        liveText !== undefined
          ? Promise.resolve(liveText)
          : this.io.readFile(t.path),
        initFrontmatterWasm(),
      ]);
      const text = liveText ?? diskText;
      noteOpenTrace.mark("readFile+wasm done");
      // The user may have switched tabs while loading — only apply if this
      // tab is still the active one.
      if (this.currentTab?.id !== t.id) return;
      const state = EditorState.create({
        doc: text,
        extensions: this.extensions,
      }).update({ effects: this.settingsEffects() }).state;
      noteOpenTrace.mark("EditorState.create done");
      this.statesRef.set(t.id, state);
      if (isLiveDirty) {
        this.dirtyRef.add(t.id);
      }
      view.setState(state);
      this.applyPendingMentionLinks(t.path);
      noteOpenTrace.mark("view.setState done");
      this.setTabMode(t.viewMode ?? "edit");
      this.restoreFolds(t.path);
      this.queueDocStats(text);
      this.applySelectionStats(state);
      // Reset scroll asynchronously on the next animation frame so CodeMirror's
      // setState does not trigger a forced synchronous layout/reflow during showTab.
      requestAnimationFrame(() => {
        if (view.scrollDOM) {
          view.scrollDOM.scrollTop = 0;
        }
      });
      noteOpenTrace.mark("showTab ready");
      this.onDocumentReady?.();
      // Notify active note changed after the note is loaded and ready
      this.services.emitLifecycleEvent?.("workspace:active-note-changed", {
        path: t.path,
        title: t.title,
      });
      if (t.line) this.revealLine(t.line);
      this.revealSubpathOnce(t);
    } catch (err) {
      const pending = this.pendingMentionLinks.get(t.path);
      this.pendingMentionLinks.delete(t.path);
      pending?.forEach((edit) => edit.resolve(false));
      console.error("[EditorView] open_file failed:", err);
      this.io.setStatus(`Open error: ${String(err)}`);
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
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      const t = this.currentTab;
      if (t) void this.saveTab(t.id);
    }, AUTOSAVE_DEBOUNCE_MS);
  }

  /**
   * Persist one tab. The live tab is the source of truth for the path: a
   * move can repoint a tab's path in place (stable id), and `tabMetaRef`
   * may still hold the pre-move snapshot for background tabs.
   */
  async saveTab(tabId: string) {
    const liveTab = this.currentTab;
    const isActive = liveTab?.id === tabId;
    const meta =
      isActive && liveTab
        ? { path: liveTab.path, name: liveTab.title }
        : this.tabMetaRef.get(tabId);
    if (!meta) return;

    if (this.paneId && editorControllerRegistry.has(this.paneId)) {
      await editorControllerRegistry.savePath(meta.path, this.paneId);
    } else {
      await this.executeSave(meta.path, tabId);
    }
  }

  async executeSave(path: string, preferredTabId?: string): Promise<void> {
    const liveTab = this.currentTab;
    const isActive = liveTab?.path === path;
    const tabId =
      (isActive && liveTab ? liveTab.id : undefined) ??
      preferredTabId ??
      Array.from(this.tabMetaRef.entries()).find(([, m]) => m.path === path)?.[0];
    if (!tabId) return;

    const state =
      (isActive ? this.view?.state : undefined) ?? this.statesRef.get(tabId);
    if (!state) return;
    // Capture the live state NOW: a subsequent transaction must not let this
    // save persist a newer doc than the one being written.
    if (isActive && this.view) this.statesRef.set(tabId, this.view.state);

    const sent = state.doc.toString();
    if (isActive) this.io.setSaveStatus("saving");
    try {
      const written = await this.io.saveFile(path, sent);
      // The backend may apply save-time linting. Mirror the correction back
      // into the live document — but only when the user has typed nothing
      // since the save started, and never into a background tab (its cached
      // state re-reads from disk on activation). CM6 maps the cursor through
      // the replacement; the lint joins undo history like any edit.
      if (
        typeof written === "string" &&
        written !== sent &&
        isActive &&
        this.view?.state.doc.toString() === sent
      ) {
        this.view.dispatch({
          changes: { from: 0, to: this.view.state.doc.length, insert: written },
        });
        this.statesRef.set(tabId, this.view.state);
        this.cancelScheduledSave();
      }
      const hasConcurrentEdits =
        isActive && this.view && this.view.state.doc.toString() !== sent;
      if (!hasConcurrentEdits) {
        this.dirtyRef.delete(tabId);
        this.services.markTabDirty(tabId, false);
        this.services.emitLifecycleEvent?.("workspace:note-saved", {
          path,
        });
        if (isActive) {
          this.io.setSaveStatus("saved");
          void this.io.refreshBacklinks(path);
        }
        editorControllerRegistry.notifySaved(path);
      } else if (isActive) {
        this.io.setSaveStatus("unsaved");
      }
    } catch (err) {
      console.error("[EditorView] save_file failed:", err);
      this.io.setStatus(`Save error: ${String(err)}`);
      if (isActive) this.io.setSaveStatus("unsaved");
    }
  }

  /** Save the tab only if it has unsaved edits (blur/unmount guards). */
  flushIfDirty(tabId: string) {
    if (this.dirtyRef.has(tabId)) {
      const path =
        this.currentTab?.id === tabId
          ? this.currentTab.path
          : this.tabMetaRef.get(tabId)?.path;
      if (path && this.paneId && editorControllerRegistry.has(this.paneId)) {
        void editorControllerRegistry.flushPathIfDirty(path, this.paneId);
      } else {
        void this.saveTab(tabId);
      }
    }
  }
  /** Reset a fair-sleep timer so a manual save doesn't double-fire. */
  cancelScheduledSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    const path = this.currentTab?.path;
    if (path && this.paneId && editorControllerRegistry.has(this.paneId)) {
      editorControllerRegistry.cancelScheduledSave(path);
    }
  }

  applyRemoteChanges(path: string, changes: ChangeSet): void {
    if (this.currentTab?.path === path && this.view) {
      this.view.dispatch({
        changes,
        annotations: [
          Transaction.remote.of(true),
          Transaction.addToHistory.of(false),
        ],
      });
    }

    for (const [tabId, meta] of this.tabMetaRef.entries()) {
      if (meta.path === path) {
        this.dirtyRef.add(tabId);
        if (this.currentTab?.id !== tabId) {
          const cached = this.statesRef.get(tabId);
          if (cached) {
            try {
              const tr = cached.update({
                changes,
                annotations: [
                  Transaction.remote.of(true),
                  Transaction.addToHistory.of(false),
                ],
              });
              this.statesRef.set(tabId, tr.state);
            } catch {
              // Version drift or length mismatch: evict so activation reloads cleanly
              this.statesRef.delete(tabId);
            }
          }
        }
      }
    }
  }

  markPathSaved(path: string): void {
    for (const [tabId, meta] of this.tabMetaRef.entries()) {
      if (meta.path === path) {
        this.dirtyRef.delete(tabId);
        this.services.markTabDirty(tabId, false);
      }
    }
    if (this.currentTab?.path === path) {
      this.dirtyRef.delete(this.currentTab.id);
      this.io.setSaveStatus("saved");
    }
  }

  markPathDirty(path: string): void {
    for (const [tabId, meta] of this.tabMetaRef.entries()) {
      if (meta.path === path) {
        this.dirtyRef.add(tabId);
        this.services.markTabDirty(tabId, true);
      }
    }
    if (this.currentTab?.path === path) {
      this.dirtyRef.add(this.currentTab.id);
      this.io.setSaveStatus("unsaved");
    }
  }

  isPathDirty(path: string): boolean {
    if (
      this.currentTab?.path === path &&
      this.dirtyRef.has(this.currentTab.id)
    ) {
      return true;
    }
    for (const [tabId, meta] of this.tabMetaRef.entries()) {
      if (meta.path === path && this.dirtyRef.has(tabId)) {
        return true;
      }
    }
    return false;
  }

  hasDocForPath(path: string): boolean {
    if (this.currentTab?.path === path) return true;
    for (const meta of this.tabMetaRef.values()) {
      if (meta.path === path) return true;
    }
    return false;
  }

  getLoadedDocTextForPath(path: string): string | undefined {
    if (
      this.currentTab?.path === path &&
      this.statesRef.has(this.currentTab.id)
    ) {
      if (this.view) return this.view.state.doc.toString();
      return this.statesRef.get(this.currentTab.id)?.doc.toString();
    }
    for (const [tabId, meta] of this.tabMetaRef.entries()) {
      if (meta.path === path && this.statesRef.has(tabId)) {
        return this.statesRef.get(tabId)?.doc.toString();
      }
    }
    return undefined;
  }
  /**
   * Persist one tab's pending edits to an explicit path, bypassing saveTab's
   * current-tab metadata. A history navigation repoints the ACTIVE tab in
   * place: the incoming tab is already `currentTab`, so saveTab would write
   * the fresh doc to the fresh path — the outgoing doc's edits would be lost
   * the moment its cache slot is repointed.
   */
  private async flushToPath(tabId: string, path: string) {
    const state = this.statesRef.get(tabId);
    if (!state) return;
    this.io.setSaveStatus("saving");
    try {
      await this.io.saveFile(path, state.doc.toString());
      this.dirtyRef.delete(tabId);
      this.services.markTabDirty(tabId, false);
      this.services.emitLifecycleEvent?.("workspace:note-saved", { path });
    } catch (err) {
      console.error("[EditorView] history-swap flush failed:", err);
      this.io.setStatus(`Save error: ${String(err)}`);
      this.io.setSaveStatus("unsaved");
    }
  }

  /**
   * Reload the active tab from disk, discarding local edits ("Discard"
   * conflict path). The event that triggered the banner read the file
   * already, but we re-read here so the state always reflects the latest
   * disk content, not a snapshot.
   */
  async reloadActiveFromDisk() {
    const t = this.currentTab;
    const view = this.view;
    if (!t || !view) return;
    try {
      const text = await this.io.readFile(t.path);
      const state = EditorState.create({
        doc: text,
        extensions: this.extensions,
      }).update({ effects: this.settingsEffects() }).state;
      this.statesRef.set(t.id, state);
      view.setState(state);
      this.applyPendingMentionLinks(t.path);
      this.onDocumentReady?.();
      this.dirtyRef.delete(t.id);
      this.services.markTabDirty(t.id, false);
      this.io.setSaveStatus("saved");
      this.io.setStatus(null);
      this.cancelScheduledSave();
    } catch (err) {
      console.error("[EditorView] discardAndReload failed:", err);
    }
  }

  /**
   * Forget caches for tabs that are no longer open, flushing dirty ones
   * first. Prune-on-close keeps closed tabs' full EditorStates from
   * lingering; `pruneClosedTabCaches` carries the path-aware move safety.
   */
  prune() {
    pruneClosedTabCaches<EditorState>(
      {
        states: this.statesRef,
        scroll: this.scrollRef,
        dirty: this.dirtyRef,
        tabMeta: this.tabMetaRef,
      },
      {
        getOpenTabIds: () => this.services.getOpenTabIds(),
        getOpenTabPaths: () => this.services.getOpenTabPaths(),
        getTabInfo: (id) => this.services.getTabInfo(id),
      },
      (id) => void this.saveTab(id),
    );
    evictLruStates(
      {
        states: this.statesRef,
        scroll: this.scrollRef,
        dirty: this.dirtyRef,
        tabMeta: this.tabMetaRef,
      },
      this.currentTab?.id,
      10,
    );
  }

  /**
   * Apply editor settings to every state this controller owns — the live view
   * and each cached tab state. Reconfiguring only the live view would leave
   * every other open tab on the old tab size / line-number setting until it is
   * recreated.
   */
  private applyEditorSettings(settings: EditorSettings) {
    const prev = this.editorSettings;
    if (
      prev.tabSize === settings.tabSize &&
      prev.autoPairBrackets === settings.autoPairBrackets &&
      prev.showLineNumbers === settings.showLineNumbers &&
      prev.readableLineLength === settings.readableLineLength
    ) {
      return;
    }
    this.editorSettings = settings;
    const effects = editorSettingsCompartment.reconfigure(
      editorSettingsExtensions(settings),
    );
    if (this.view && this.currentMode === "edit") {
      this.view.dispatch({ effects });
    }
    for (const [tabId, state] of this.statesRef) {
      // The active tab's cache is a snapshot from its last save/show; the live
      // view is the source of truth after the dispatch above.
      if (tabId === this.currentTab?.id && this.view) {
        this.statesRef.set(tabId, this.view.state);
        continue;
      }
      this.statesRef.set(tabId, state.update({ effects }).state);
    }
  }

  /** Release the view and timers (unmount). */
  destroy() {
    for (const queued of this.pendingMentionLinks.values()) {
      queued.forEach((edit) => edit.resolve(false));
    }
    this.pendingMentionLinks.clear();
    this.pluginUnsubscribe?.();
    this.settingsUnsubscribe?.();
    this.cancelScheduledSave();
    clearTimeout(this.statsTimer);
    this.statsTimer = undefined;
    clearTimeout(this.selectionTimer);
    this.selectionTimer = undefined;
    clearTimeout(this.selectionStatsTimer);
    this.selectionStatsTimer = undefined;
    this.view?.destroy();
    this.view = null;
  }
}
