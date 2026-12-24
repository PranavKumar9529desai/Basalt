import type { EditorSettings } from "@workspace/editor";
import { commandService } from "@workspace/commands/pure";
import { ASSET_FORMATS, DisposableStore, extensionOf } from "@workspace/utils/pure";
import {
  convertFileSrc,
  expectSuccess,
  materializePasteAssets,
} from "@workspace/platform";
import {
  normalizePasteMediaFetch,
  type PastedImageData,
  type PickerServices,
  type ViewServices,
} from "@workspace/views/contracts";
import type { Workspace, WorkspaceLeaf } from "../features/workspace";
import { leafPath, leafTitle } from "../shared/actions/workspaceLeaves";
import type { App, AppEventTopic } from "../shared/app";
import {
  assetToPickerCandidate,
  fetchAssets,
  filterAssets,
  type AssetFilter,
} from "../features/assets";
import {
  installSubpathResolver,
  pluginRuntime,
  type ExtensionSpec,
} from "../features/editor";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts that must stay out of the boot graph
import { pluginEventBus } from "../features/plugins/lib/pluginEventBus";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts that must stay out of the boot graph
import { usePluginsStore } from "../features/plugins/store";
async function loadSearchStore() {
  // oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1/4.2d): keep the search store out of the static boot graph
  return (await import("../features/search/store")).useSearchStore;
}
async function loadSearchApi() {
  // oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1/4.2d): keep search UI chunks out of the static boot graph
  return await import("../features/search/lib/searchApi");
}
async function loadNoteToPickerCandidate() {
  // oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1/4.2d): keep search UI chunks out of the static boot graph
  return (await import("../features/search/lib/toPickerCandidate"))
    .toPickerCandidate;
}
import { getSetting, setSetting, useSettingsStore } from "../features/settings";
import { editTaskRow, toggleTaskRow } from "../features/tasks";
import { refreshVaultTree, useVaultTreeStore } from "../features/vault";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot wiring: the canonical link rules live with the tree index they serve
import { createLinkKeyRules, setLinkKeyRules } from "../features/vault/lib/treeIndex";
import { openInSystem } from "../shared/actions/openEntry";
import { repointPaths } from "../shared/actions/repointPaths";
import {
  createNoteFromQuery,
  findLinkTarget,
  openNote,
  renameTabNote,
  revealFolder,
} from "../shared/actions/workspaceActions";
import { isActiveEditorLeaf } from "../shared/hooks/useActiveNote";
import { clipboardService } from "../shared/services/clipboardService";
import { subscribeTabStructure } from "./workspaceStructureSubscription";

const MAX_ASSET_URL_CACHE = 2048;
const assetUrlCache = new Map<string, string>();

export function clearAssetUrlCache(): void {
  assetUrlCache.clear();
}

function getAssetUrl(absPath: string): string {
  let cached = assetUrlCache.get(absPath);
  if (!cached) {
    if (assetUrlCache.size >= MAX_ASSET_URL_CACHE) {
      assetUrlCache.clear();
    }
    cached = convertFileSrc(absPath);
    assetUrlCache.set(absPath, cached);
  }
  return cached;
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
  services: ViewServices;
  pickerServices: PickerServices;
  /**
   * Per-file view states captured from closing tabs since the last drain,
   * merged into the next workspace save by the runtime persistence write.
   */
  drainFileViewStates(): Array<{ path: string; state: string }>;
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
  vaultPath: string | null;
}

/**
 * Build the `ViewServices` + `PickerServices` a vault's views read through
 * `@workspace/views`, scoped to one live runtime (ADR-0139): tab services
 * resolve against the imperative `Workspace`, file-change subscription rides
 * `app.events`, and workspace saves schedule through the workspace layout
 * pipeline. One bundle per runtime; `createAppRuntime` installs and replaces
 * it on vault switch.
 */
export function createViewServices(
  options: CreateViewServicesOptions,
): ViewServicesBundle {
  clearAssetUrlCache();
  // Subpath resolution is a boot capability, not a lazy editor-chunk side effect.
  // The same WASM instance backs the tree index's canonical link rules.
  installSubpathResolver((exports) => setLinkKeyRules(createLinkKeyRules(exports)));
  const { app, workspace, vaultPath } = options;
  const pendingFileViewStates = new Map<string, unknown>();

  // Every hub subscription handed out through this bundle rides one
  // DisposableStore, so replacing the bundle (vault switch) drops them all
  // with it instead of leaking listeners onto the hub events (ADR-0140
  // decision 43). The indexing state itself is single-sourced on
  // `app.vault`'s snapshot — this bundle keeps no copy.
  const subscriptions = new DisposableStore();
  let bundleDisposed = false;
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

  const services: ViewServices = {
    endpoints: app.endpoints,
    directTransport: app.directTransport,
    documentAuthority: app.documentAuthority,
    get vaultPath(): string | null {
      return vaultPath;
    },
    openNote,
    createNoteFromQuery: (name, options) =>
      createNoteFromQuery(name, options),
    markTabDirty: () => {
      // The imperative tab chrome has no dirty-dot surface and no reader of
      // per-tab dirty flags remains: dirty truth lives in
      // `editorControllerRegistry.isPathDirty` and the working-copy registry.
    },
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
    isMermaidTrusted: () => getSetting("mermaidVaultTrust"),
    trustMermaidVault: () => {
      setSetting("mermaidVaultTrust", true);
    },
    refreshVaultTree: () => refreshVaultTree(),
    runPathMove: (applyMove) => repointPaths(applyMove, refreshVaultTree),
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
      useVaultTreeStore.subscribe((state, prev) => {
        if (state.treeIndex !== prev.treeIndex) cb();
      }),
    setTabViewState: (tabId, state) => {
      const leaf = leafById(tabId);
      if (!leaf) return;
      leaf.setViewState(
        { state: { ...leaf.state, viewState: state } },
        { pushHistory: false },
      );
    },
    scheduleWorkspaceSave: () => {
      workspace.requestSaveLayout();
    },
    persistFileViewState: (path, state) => {
      if (!path || path.startsWith("view://") || path.startsWith("folder://")) {
        return;
      }
      pendingFileViewStates.set(path, state);
      workspace.requestSaveLayout();
    },
    openSearch: (query) => {
      void loadSearchStore().then((useSearchStore) =>
        useSearchStore.getState().openSearchWithQuery(query),
      );
    },
    getPastePolicy: () => ({
      defaultPasteMode: getSetting("defaultPasteMode"),
      pastedUrlMode: getSetting("pastedUrlMode"),
      pasteMediaFetch: normalizePasteMediaFetch(getSetting("pasteMediaFetch")),
      pasteShowProvenance: getSetting("pasteShowProvenance"),
    }),
    getEditorSettings: () =>
      readEditorSettings(useSettingsStore.getState().values),
    onEditorSettingsChanged: (cb) => {
      let prev = readEditorSettings(useSettingsStore.getState().values);
      return useSettingsStore.subscribe((state) => {
        const next = readEditorSettings(state.values);
        if (editorSettingsEqual(prev, next)) return;
        prev = next;
        cb(next);
      });
    },
    renameNote: renameTabNote,
    resolveAsset: (target, sourcePath) => {
      if (!vaultPath) return null;
      const path = findLinkTarget(target, sourcePath)?.path ?? vaultRelativeTarget(target);
      if (!path) return null;
      const ext = extensionOf(path);
      if (ext === "html" || ASSET_FORMATS[ext.toLowerCase()]?.surface !== "in-app") {
        return null;
      }
      const normalizedVault = vaultPath.replace(/\\/g, "/").replace(/\/+$/, "");
      return getAssetUrl(`${normalizedVault}/${path}`);
    },
    openInSystem: (path) => {
      void openInSystem(path);
    },
    showNotice: (message, timeoutMs) => {
      usePluginsStore.getState().addNotice(message, timeoutMs);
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
      await app.editorControllers?.flushPathIfDirty(path);
      const configuredSequence = getSetting("tasksStatusSequence")
        .split(",")
        .map((status) => status.trim())
        .filter(Boolean);
      const statusSequence =
        configuredSequence.length > 0
          ? configuredSequence
          : ["in_progress", "done"];
      const next = await toggleTaskRow(
        path,
        line,
        statusSequence,
        expectedLine,
      );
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
    onEditTask: editTaskRow,
    flushNoteIfDirty: (path) =>
      app.editorControllers?.flushPathIfDirty(path) ?? Promise.resolve(),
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
          commandService.execute(commandId);
        },
      });
    },
    subscribePluginExtensions: (cb) => {
      if (!app.plugins) return () => {};
      let prev = app.plugins.editorExtensions;
      return app.plugins.subscribe(() => {
        const next = app.plugins.editorExtensions;
        if (next !== prev) {
          prev = next;
          cb();
        }
      });
    },
    emitLifecycleEvent: (eventName, payload) => {
      pluginEventBus.emit(eventName, payload);
    },
    findLinkTarget,
    revealFolder,
    listFolders: () =>
      useVaultTreeStore
        .getState()
        .treeNodes.filter((node) => node.kind === "folder")
        .map((node) => node.path),
    readPasteImage: async (): Promise<PastedImageData | null> => {
      const read = await clipboardService.readImage();
      if (!read) return null;
      return { kind: "encoded", mime: read.mime, data: read.data };
    },
    workingCopies: app.workingCopies,
    viewStates: app.viewStates,
    views: app.views,
  };

  const pickerServices: PickerServices = {
    searchNotes: async (query) => {
      const [{ searchFiles }, toPickerCandidate] = await Promise.all([
        loadSearchApi(),
        loadNoteToPickerCandidate(),
      ]);
      const results = await searchFiles(query, 20, app.directTransport);
      return results.map(toPickerCandidate);
    },
    listAssets: async (query, kind) => {
      const assets = await fetchAssets();
      const filtered = filterAssets(assets, (kind ?? "all") as AssetFilter, query);
      return filtered.map(assetToPickerCandidate);
    },
  };

  return {
    services,
    pickerServices,
    drainFileViewStates: () => {
      const drained = Array.from(pendingFileViewStates.entries()).map(
        ([path, state]) => ({ path, state: JSON.stringify(state) }),
      );
      pendingFileViewStates.clear();
      return drained;
    },
    dispose: () => {
      bundleDisposed = true;
      subscriptions.dispose();
    },
  };
}
