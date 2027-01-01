import type { EditorSettings, ExtensionSpec } from "@workspace/editor";
import type { EditorViewServices } from "../features/editor/types";
import type { CommandService } from "@workspace/commands/pure";
import { ASSET_FORMATS, DisposableStore, extensionOf } from "@workspace/utils/pure";
import {
  convertFileSrc,
  expectSuccess,
  materializePasteAssets,
} from "@workspace/platform";
import { normalizePasteMediaFetch, type PastedImageData } from "@workspace/app-api";
import type { PickerServices } from "@workspace/ui/components/preview";
import type { Workspace, WorkspaceLeaf } from "../features/workspace";
import { leafPath, leafTitle } from "../shared/actions/workspaceLeaves";
import type { App, AppEventTopic } from "../shared/app";
import {
  assetToPickerCandidate,
  fetchAssets,
  filterAssets,
  type AssetFilter,
} from "../features/assets";
import { EditorPaneStatus, pluginRuntime } from "../features/editor/runtime";
import { pluginEventBus } from "../features/plugins";
async function loadSearchApi() {
  return await import("../features/search/lib/searchApi");
}
async function loadNoteToPickerCandidate() {
  return (await import("../features/search/lib/toPickerCandidate"))
    .toPickerCandidate;
}
import { createVaultTreeLinkKeyRules } from "../features/vault/runtime";
import { openInSystem } from "../shared/actions/openEntry";
import { repointPaths } from "../shared/actions/repointPaths";
import {
  createNoteFromQuery,
  openNote,
  renameTabNote,
  revealFolder,
} from "../shared/actions/workspaceActions";
import { isActiveEditorLeaf } from "../shared/hooks/useActiveNote";
import type { NoticeService } from "../shared/app/NoticeService";
import type { ClipboardService } from "../shared/services/clipboardService";
import type { WasmRuntimeService } from "../shared/session/wasmService";
import { subscribeTabStructure } from "./workspaceStructureSubscription";
import type { HostPresentation } from "../shared/app/hostPresentation";

const MAX_ASSET_URL_CACHE = 2048;

function createAssetUrlCache(): { get(absPath: string): string; clear(): void } {
  const cache = new Map<string, string>();
  return {
    get(absPath: string): string {
      let cached = cache.get(absPath);
      if (!cached) {
        if (cache.size >= MAX_ASSET_URL_CACHE) {
          cache.clear();
        }
        cached = convertFileSrc(absPath);
        cache.set(absPath, cached);
      }
      return cached;
    },
    clear(): void {
      cache.clear();
    },
  };
}

function vaultRelativeTarget(target: string): string | null {
  const path = target.replace(/\\/g, "/");
  if (
    !path ||
    path.startsWith("/") ||
    /^[a-zA-Z]:\//.test(path) ||
    path.split("/").some((part) => part === "." || part === "..")
  ) {
    return null;
  }
  return path;
}

function readEditorSettings(values: Record<string, unknown>): EditorSettings {
  return {
    tabSize: values.tabSize as "2" | "4" | "tab",
    autoPairBrackets: values.autoPairBrackets as boolean,
    showLineNumbers: values.showLineNumbers as boolean,
    readableLineLength: values.readableLineLength as boolean,
    foldHeading: Boolean(values.foldHeading),
    foldIndent: Boolean(values.foldIndent),
    showFloatingToolbar: Boolean(values.showFloatingToolbar),
    showInsertPlaceholder: Boolean(values.showInsertPlaceholder),
    spellcheck: values.spellcheck !== false,
  };
}

function editorSettingsEqual(a: EditorSettings, b: EditorSettings): boolean {
  const keys = Object.keys(a) as (keyof EditorSettings)[];
  return keys.every((key) => a[key] === b[key]);
}

export interface ViewServicesBundle {
  services: EditorViewServices;
  pickerServices: PickerServices;
  /**
   * Drop every subscription this bundle handed out (file-change and
   * indexing-settled) and refuse new ones. The runtime calls this when the
   * bundle is replaced on vault switch.
   */
  dispose(): void;
}

export interface CreateViewServicesOptions {
  app: App;
  workspace: Workspace;
  commands: CommandService;
  clipboard: ClipboardService;
  wasm: WasmRuntimeService<unknown>;
  notices?: NoticeService;
  hostPresentation: HostPresentation;
}

/**
 * Build the `ViewServices` + `PickerServices` a vault's views read through
 * the host runtime, scoped to one live runtime (ADR-0139): tab services
 * resolve against the imperative `Workspace`, file-change subscription rides
 * `app.events`, and workspace saves schedule through the workspace layout
 * pipeline. One bundle per runtime; `createAppRuntime` installs and replaces
 * it on vault switch.
 */
export function createViewServices(
  options: CreateViewServicesOptions,
): ViewServicesBundle {
  const assetUrlCache = createAssetUrlCache();
  const {
    app,
    workspace,
    commands,
    clipboard,
    wasm,
    notices,
    hostPresentation,
  } = options;
  const tree = app.presentation.vaultTree;
  const findLinkTarget = (name: string, sourcePath?: string) =>
    tree.store.getState().treeIndex.findLinkTarget(name, sourcePath);
  const settingsData = hostPresentation.settingsData;
  const subscriptions = new DisposableStore();
  subscriptions.add(() => assetUrlCache.clear());
  const paneStatus = new EditorPaneStatus(); subscriptions.add(() => paneStatus.dispose());
  let bundleDisposed = false;
  void wasm.ensureLoaded().catch(() => undefined);
  subscriptions.add(
    wasm.registerLinkRulesInstaller((exports) => {
      try {
        tree.setLinkKeyRules(
          createVaultTreeLinkKeyRules(
            exports as Parameters<typeof createVaultTreeLinkKeyRules>[0],
          ),
        );
      } catch (err) {
        console.error("[viewServices] link rules install failed:", err);
      }
    }),
  );
  const trackSubscription = (off: () => void): (() => void) => {
    if (bundleDisposed) {
      off();
      return () => {};
    }
    return subscriptions.add(off);
  };
  // Subscribe `cb` to any ingress topics, payload ignored; the combined
  // unsubscribe rides the bundle DisposableStore above.
  const onAnyTopic = (topics: readonly AppEventTopic[], cb: () => void) => {
    if (!app.events) return () => {};
    const offs = topics.map((topic) =>
      app.events.on(topic as "vault:changed", () => cb()),
    );
    return trackSubscription(() => offs.forEach((off) => off()));
  };

  const leafById = (tabId: string): WorkspaceLeaf | null =>
    workspace.getLeafById(tabId);
  const services: EditorViewServices = {
    noteIoCache: app.presentation.noteIoCache,
    paneStatus,
    editorStatus: app.presentation.editorStatus,
    tableCursor: app.presentation.tableCursor,
    renameSignal: app.presentation.renameSignal,
    lightbox: app.presentation.lightbox,
    endpoints: app.endpoints,
    directTransport: app.directTransport,
    documentAuthority: app.documentAuthority,
    get vaultPath(): string | null {
      return app.vault?.vaultPath ?? null;
    },
    openNote,
    createNoteFromQuery: (name, options) =>
      createNoteFromQuery(name, options),
    clearRenameOnOpen: (tabId) => {
      const leaf = leafById(tabId);
      if (!leaf || leaf.state.renameOnOpen !== true) return;
      leaf.setViewState(
        { state: { ...leaf.state, renameOnOpen: false } },
        { pushHistory: false },
      );
    },
    getActiveNote: () => workspace.getActiveNote(),
    onActiveNoteChanged: (cb) => {
      if (!app.events) return () => {};
      let last = workspace.getActiveNote();
      const off = app.events.on("workspace:active-note-changed", () => {
        const next = workspace.getActiveNote();
        if (next?.path === last?.path && next?.name === last?.name) return;
        last = next;
        cb(next);
      });
      return trackSubscription(off);
    },
    isActiveEditorLeaf,
    isIndexing: () => app.vault?.isIndexing ?? false,
    isMermaidTrusted: () => settingsData.get("mermaidVaultTrust"),
    trustMermaidVault: () => {
      settingsData.set("mermaidVaultTrust", true);
    },
    refreshVaultTree: () => tree.refresh.refresh(),
    runPathMove: async (applyMove) => {
      const capturedMoves: Array<{ from: string; to: string }> = [];
      await repointPaths(async () => {
        const moves = await applyMove();
        capturedMoves.push(...moves);
        return moves;
      }, () => tree.refresh.refresh());
      for (const { from, to } of capturedMoves) {
        app.viewStates?.rekey(from, to);
      }
    },
    onIndexingSettled: (cb) => {
      const vault = app.vault;
      if (!vault?.subscribeIndexing || !vault.indexingSnapshot) return () => {};
      // Fire only on settle-epoch transitions of the hub snapshot; plain
      // progress reports (the common case) dedupe away here.
      let lastSettleEpoch = vault.indexingSnapshot.settleEpoch;
      const off = vault.subscribeIndexing(() => {
        const settleEpoch = vault.indexingSnapshot.settleEpoch;
        if (settleEpoch === lastSettleEpoch) return;
        lastSettleEpoch = settleEpoch;
        cb();
      });
      return trackSubscription(off);
    },
    getOpenTabIds: () => new Set(workspace.getAllLeaves().map((l) => l.id)),
    getOpenTabPaths: () =>
      new Set(
        workspace
          .getAllLeaves()
          .map((l) => leafPath(l))
          .filter((p) => p.length > 0),
      ),
    getTabInfo: (tabId) => {
      const leaf = leafById(tabId);
      return leaf ? { path: leafPath(leaf), title: leafTitle(leaf) } : null;
    },
    onTabStructureChanged: (cb) => {
      if (!app.events) return () => {};
      return trackSubscription(subscribeTabStructure(workspace, app.events, cb));
    },
    // External-only typed event (ADR-0140 decisions 7-8): the ingress
    // classifies app-origin batches onto `vault:changed` only, so own
    // saves and app mutations stay off editor/preview surfaces through
    // this seam. Tree/link surfaces keep their own `vault:changed` reads.
    onFileChanged: (handler) => {
      const off = app.events?.on("vault:external-changed", (batch) =>
        handler({
          paths: batch.paths,
          changes: batch.changes.map((change) => ({
            path: change.path,
            oldPath: change.oldPath ?? undefined,
            kind:
              change.kind === "removed"
                ? "deleted"
                : change.kind === "metadata"
                  ? "modified"
                  : change.kind,
            needsTreeRefresh:
              change.structural || batch.needsTreeRefresh || batch.truncated,
          })),
          needsTreeRefresh: batch.needsTreeRefresh || batch.truncated,
          truncated: batch.truncated,
        }),
      );
      return off ? trackSubscription(off) : () => {};
    },
    // Typed ingress sub-events (ADR-0140 decision 7): the graph snapshot
    // is nodes+edges, so structure/link batches (any origin) plus
    // reset/revalidation invalidate it; plain content batches cannot.
    onVaultLinksChanged: (cb) =>
      onAnyTopic(
        ["vault:links-changed", "vault:structure-changed", "vault:reset", "vault:revalidated"],
        cb,
      ),
    // Any-origin freshness: Bases rows and folder entries re-derive from
    // arbitrary note content (properties, mtime, size), so they ride the
    // raw accepted batch plus reset/revalidation/indexing-complete.
    onVaultChanged: (cb) =>
      onAnyTopic(
        ["vault:changed", "vault:reset", "vault:revalidated", "vault:indexing-complete"],
        cb,
      ),
    onVaultTreeChanged: (cb) =>
      trackSubscription(
        tree.store.subscribe((state, prev) => {
          if (state.treeIndex !== prev.treeIndex) cb();
        }),
      ),
    scheduleWorkspaceSave: () => {
      workspace.requestSaveLayout();
    },
    openSearch: (query) => {
      void app.search.getState().openSearchWithQuery(query);
    },
    getPastePolicy: () => ({
      defaultPasteMode: settingsData.get("defaultPasteMode"),
      pastedUrlMode: settingsData.get("pastedUrlMode"),
      pasteMediaFetch: normalizePasteMediaFetch(settingsData.get("pasteMediaFetch")),
      pasteShowProvenance: settingsData.get("pasteShowProvenance"),
    }),
    getEditorSettings: () => readEditorSettings(app.settings.getAll()),
    onEditorSettingsChanged: (cb) => {
      let prev = readEditorSettings(app.settings.getAll());
      return trackSubscription(
        app.settings.onChanged(() => {
          const next = readEditorSettings(app.settings.getAll());
          if (editorSettingsEqual(prev, next)) return;
          prev = next;
          cb(next);
        }),
      );
    },
    renameNote: renameTabNote,
    resolveAsset: (target, sourcePath) => {
      const currentVaultPath = app.vault?.vaultPath ?? null;
      if (!currentVaultPath) return null;
      const path = findLinkTarget(target, sourcePath)?.path ?? vaultRelativeTarget(target);
      if (!path) return null;
      const ext = extensionOf(path);
      if (ext === "html" || ASSET_FORMATS[ext.toLowerCase()]?.surface !== "in-app") {
        return null;
      }
      const normalizedVault = currentVaultPath.replace(/\\/g, "/").replace(/\/+$/, "");
      return assetUrlCache.get(`${normalizedVault}/${path}`);
    },
    openInSystem: (path) => {
      void openInSystem(path);
    },
    showNotice: (message, timeoutMs) => {
      if (notices) {
        notices.show({
          message,
          timeoutMs: timeoutMs ?? 3000,
          scope: "vault",
          source: "plugin",
        });
        return;
      }
      app.presentation.plugins.store.getState().addNotice(message, timeoutMs);
    },
    materializeRemoteImage: async (url, alt, notePath) => {
      const [asset] = await materializePasteAssets(app.endpoints, notePath, [
        { url, alt: alt || null },
      ]);
      if (asset?.path) return { path: asset.path };
      return {
        error: asset?.warning ? "fetch-failed" : "host-not-allowed",
      };
    },
    getDrawingSvg: async (target, sourcePath) => {
      const path = findLinkTarget(target, sourcePath)?.path;
      if (!path) return null;
      const { getDrawingSvgPreview } = await import("../features/drawing");
      return getDrawingSvgPreview(
        (p: string) =>
          app.endpoints.queries.read_drawing({ path: p }).then(expectSuccess),
        path, { findLinkTarget },
      );
    },
    readPreviewText: (path) =>
      app.endpoints.queries.open_note({ path }).then(expectSuccess),
    classifyEntry: (path) =>
      app.endpoints.queries.classify_entry({ path }).then(expectSuccess),
    onToggleTask: async (path: string, line: number, expectedLine?: string) => {
      await app.documentAuthority.flushPath(path);
      const configuredSequence = settingsData.get("tasksStatusSequence").split(",").map((s) => s.trim()).filter(Boolean);
      const statusSequence = configuredSequence.length > 0 ? configuredSequence : ["in_progress", "done"];
      const { toggleTaskRow } = await import("../features/tasks");
      const next = await toggleTaskRow(path, line, statusSequence, expectedLine);
      if (next) {
        app.editorControllers?.reloadPath(path);
        const { invalidateBlockWidgets } = await import("@workspace/editor");
        app.editorControllers?.forEach((controller) => {
          const view = controller.getView?.();
          if (view) invalidateBlockWidgets(view);
        });
      }
      return next;
    },
    onEditTask: async (path, line) => {
      const { editTaskRow } = await import("../features/tasks");
      return editTaskRow(path, line, app.presentation.taskModal);
    },
    flushNoteIfDirty: (path) => app.documentAuthority.flushPath(path),
    reloadNote: (path) => {
      app.editorControllers?.reloadPath(path);
    },
    getPluginExtensions: () => {
      const rt = pluginRuntime();
      if (!rt) return [];
      const raw = app.plugins?.editorExtensions ?? [];
      const specs: ExtensionSpec[] = [];
      for (const item of raw) {
        const parsed = rt.parsePluginExtension(item.specKind, item.jsonPayload);
        if (parsed) specs.push(parsed);
      }
      return rt.buildPluginExtensions(specs, {
        onCommand: (commandId) => {
          commands.execute(commandId);
        },
      });
    },
    subscribePluginExtensions: (cb) => {
      if (!app.plugins) return () => {};
      let prev = app.plugins.editorExtensions;
      return trackSubscription(
        app.plugins.subscribe(() => {
          const next = app.plugins.editorExtensions;
          if (next !== prev) {
            prev = next;
            cb();
          }
        }),
      );
    },
    emitLifecycleEvent: (eventName, payload) => {
      pluginEventBus.emit(eventName, payload);
    },
    findLinkTarget,
    revealFolder,
    listFolders: () => {
      const { columns } = tree.store.getState().treeIndex;
      const folders: string[] = [];
      for (let row = 0; row < columns.count; row++) {
        if ((columns.flags[row]! & 1) !== 0) folders.push(columns.paths[row]!);
      }
      return folders;
    },
    readPasteImage: async (): Promise<PastedImageData | null> => {
      const read = await clipboard.readImage();
      if (!read) return null;
      return { kind: "encoded", mime: read.mime, data: read.data };
    },
    viewStates: app.viewStates,
    graphSessions: app.graphSessions,
    views: app.views,
  };

  const pickerServices: PickerServices = {
    searchNotes: async (query) => {
      const [{ searchFiles }, toPickerCandidate] = await Promise.all([
        loadSearchApi(),
        loadNoteToPickerCandidate(),
      ]);
      const results = await searchFiles(query, 20, app.directTransport);
      return results.map((result) => toPickerCandidate(result, app.views));
    },
    listAssets: async (query, kind) => {
      const assets = await fetchAssets(app.endpoints);
      const filtered = filterAssets(assets, (kind ?? "all") as AssetFilter, query);
      return filtered.map(assetToPickerCandidate);
    },
  };

  return {
    services,
    pickerServices,
    dispose: () => {
      bundleDisposed = true;
      subscriptions.dispose();
    },
  };
}
