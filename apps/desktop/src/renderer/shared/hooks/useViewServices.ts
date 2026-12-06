import type { PastedImageData, ViewServices } from "@workspace/views";
import {
  normalizePasteMediaFetch,
  subscribeVaultRevision,
} from "@workspace/views";
import {
  convertFileSrc,
  expectSuccess,
  materializePasteAssets,
  queries,
} from "@workspace/platform";
import { useCallback, useMemo } from "react";

import {
  editorControllerRegistry,
  pluginRuntime,
  type ExtensionSpec,
} from "../../features/editor";
import { commandService } from "@workspace/commands";
import { extensionOf, isInAppAsset } from "@workspace/ui";

import { usePluginsStore, pluginEventBus } from "../../features/plugins";
import { useTabsStore, type LeafViewState } from "../../features/tabs";
import { getActiveNote, isActiveEditorPane } from "./useActiveNote";
import { useSearchStore } from "../../features/search";
import { getSetting, useSettingsStore } from "../../features/settings";
import { editTaskRow, toggleTaskRow } from "../../features/tasks";
import {
  refreshVaultTree,
  useIndexingStore,
  useVaultTreeStore,
} from "../../features/vault";
import { clipboardService } from "../services/clipboardService";
import { appEventBridge } from "../events";
import { useGraphPersistedStatesStore } from "../../features/graph";
import type { PersistedGraphState } from "../../features/graph/types";
import { openInSystem } from "../actions/openEntry";
import type { WorkspaceShellState } from "../types/workspaceShellState";

/**
 * A vault-relative target safe to append to the vault root: no absolute paths,
 * no drive letters, no `.`/`..` segments. Link *identity* is not decided here
 * (that is the Rust link table); this only rejects targets that could escape
 * the vault when an unresolved link falls back to its written form.
 */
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

const assetUrlCache = new Map<string, string>();

function getAssetUrl(absPath: string): string {
  let cached = assetUrlCache.get(absPath);
  if (!cached) {
    cached = convertFileSrc(absPath);
    assetUrlCache.set(absPath, cached);
  }
  return cached;
}

export function useViewServices(ws: WorkspaceShellState): ViewServices {
  // Hoisted so the memo below depends on the (stable) resolver, not on the
  // workspace object itself.
  const resolveLink = ws.findLinkTarget;
  const markTabDirty = useTabsStore((s) => s.markTabDirty);
  const clearRenameOnOpen = useTabsStore((s) => s.clearRenameOnOpen);

  const getOpenTabIds = useCallback(
    () => new Set(Object.keys(useTabsStore.getState().tabs)),
    [],
  );

  const getOpenTabPaths = useCallback(
    () =>
      new Set(Object.values(useTabsStore.getState().tabs).map((t) => t.path)),
    [],
  );

  const getTabInfo = useCallback(
    (tabId: string) => useTabsStore.getState().tabs[tabId] ?? null,
    [],
  );

  const onTabStructureChanged = useCallback((cb: () => void) => {
    let last = useTabsStore.getState().persistVersion;
    return useTabsStore.subscribe((s) => {
      if (s.persistVersion !== last) {
        last = s.persistVersion;
        cb();
      }
    });
  }, []);

  // The tree index is replaced (not mutated) whenever Rust re-derives it, so
  // identity is the change signal — link classification baked into editor
  // decorations must be re-derived on it.
  const onVaultTreeChanged = useCallback((cb: () => void) => {
    return useVaultTreeStore.subscribe((state, prev) => {
      if (state.treeIndex !== prev.treeIndex) cb();
    });
  }, []);

  const onActiveNoteChanged = useCallback(
    (cb: (note: { path: string; name: string } | null) => void) => {
      let last = getActiveNote();
      return useTabsStore.subscribe(() => {
        const next = getActiveNote();
        if (next?.path === last?.path && next?.name === last?.name) return;
        last = next;
        cb(next);
      });
    },
    [],
  );

  const onVaultLinksChanged = useCallback(
    (cb: () => void) => subscribeVaultRevision(cb),
    [],
  );

  // The usable-index transition is a store event, not an IPC event: the
  // progress/complete payloads both land in the store, and `setComplete`
  // flips `isIndexing` off exactly when the index becomes queryable.
  const onIndexingSettled = useCallback((cb: () => void) => {
    return useIndexingStore.subscribe((state, prev) => {
      if (prev.isIndexing && !state.isIndexing) cb();
    });
  }, []);

  const onToggleTask = useCallback(
    async (path: string, line: number, expectedLine?: string) => {
      await editorControllerRegistry.flushPathIfDirty(path);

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
        editorControllerRegistry.reloadPath(path);

        // Rows live in other files, so every open pane's query widgets are now
        // stale. Invalidate each one; the kernel refetches per view.
        const { invalidateBlockWidgets } = await import("@workspace/editor");
        editorControllerRegistry.forEach((controller) => {
          const view = controller.getView?.();
          if (view) invalidateBlockWidgets(view);
        });
      }
      return next;
    },
    [],
  );

  const getPluginExtensions = useCallback(() => {
    const rt = pluginRuntime();
    if (!rt) return [];
    const raw = usePluginsStore.getState().editorExtensions;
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
  }, []);

  const subscribePluginExtensions = useCallback((cb: () => void) => {
    return usePluginsStore.subscribe((state, prev) => {
      if (state.editorExtensions !== prev.editorExtensions) {
        cb();
      }
    });
  }, []);

  const emitLifecycleEvent = useCallback(
    (eventName: string, payload: unknown) => {
      pluginEventBus.emit(eventName, payload);
    },
    [],
  );

  return useMemo(
    () => ({
      openNote: ws.openNote,
      markTabDirty,
      clearRenameOnOpen,
      getActiveNote,
      onActiveNoteChanged,
      isActiveEditorPane,
      vaultPath: ws.vaultPath,
      isIndexing: () => useIndexingStore.getState().isIndexing,
      refreshVaultTree: () => refreshVaultTree(),
      onIndexingSettled,
      getOpenTabIds,
      getOpenTabPaths,
      getTabInfo,
      onTabStructureChanged,
      onFileChanged: (handler) =>
        appEventBridge.subscribe("vault:changed", (batch) =>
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
        ),
      onVaultLinksChanged,
      onVaultTreeChanged,
      getGraphState: (tabPath) =>
        useGraphPersistedStatesStore.getState().getPersistedState(tabPath),
      persistGraphState: (tabPath, state) => {
        if (state !== null && typeof state !== "object") return;
        useGraphPersistedStatesStore
          .getState()
          .setPersistedState(tabPath, state as PersistedGraphState | null);
      },
      setTabViewState: (tabId: string, state: unknown) => {
        useTabsStore.getState().setTabViewState(tabId, state as LeafViewState);
      },
      persistFileViewState: (path: string, state: unknown) => {
        if (!path || path.startsWith("view://") || path.startsWith("folder://")) return;
        void queries
          .save_file_memento({ path, memento: state })
          .then(expectSuccess)
          .catch(() => {});
      },
      openSearch: (query: string) => {
        void useSearchStore.getState().openSearchWithQuery(query);
      },
      getPastePolicy: () => ({
        defaultPasteMode: getSetting("defaultPasteMode"),
        pastedUrlMode: getSetting("pastedUrlMode"),
        pasteMediaFetch: normalizePasteMediaFetch(getSetting("pasteMediaFetch")),
        pasteShowProvenance: getSetting("pasteShowProvenance"),
      }),
      getEditorSettings: () => ({
        tabSize: getSetting("tabSize"),
        autoPairBrackets: getSetting("autoPairBrackets"),
        showLineNumbers: getSetting("showLineNumbers"),
        readableLineLength: getSetting("readableLineLength"),
        foldHeading: getSetting("foldHeading"),
        foldIndent: getSetting("foldIndent"),
        showFloatingToolbar: getSetting("showFloatingToolbar") ?? false,
        spellcheck: getSetting("spellcheck") ?? true,
      }),
      onEditorSettingsChanged: (cb) =>
        useSettingsStore.subscribe((state) => {
          cb({
            tabSize: state.values.tabSize as "2" | "4" | "tab",
            autoPairBrackets: state.values.autoPairBrackets as boolean,
            showLineNumbers: state.values.showLineNumbers as boolean,
            readableLineLength: state.values.readableLineLength as boolean,
            foldHeading: Boolean(state.values.foldHeading),
            foldIndent: Boolean(state.values.foldIndent),
            showFloatingToolbar: Boolean(state.values.showFloatingToolbar),
            spellcheck: state.values.spellcheck !== false,
          });
        }),
      renameNote: ws.renameNote,
      resolveAsset: ws.vaultPath
        ? (target: string) => {
            // Resolution is a lookup into the table Rust shipped with the
            // tree (`linkKeys`), never extension arithmetic on this side. An
            // unindexed-but-vault-relative asset keeps its written path (the
            // asset protocol decides whether it exists).
            const resolved = resolveLink(target)?.path;
            const path = resolved ?? vaultRelativeTarget(target);
            if (!path) return null;
            // `asset://` is a privileged, unsandboxed origin (`corsEnabled`):
            // framing an html asset there would execute pasted code as a
            // normal document. An html asset is only ever served over
            // `widget://<minted-id>` (ADR-104), so never mint an asset URL for
            // it — the card and the leaf ask the host explicitly instead.
            if (extensionOf(path) === "html") return null;
            // Only in-app formats get a URL. Everything else (mp4, mkv, tiff,
            // heic, office docs) has no in-app renderer, so the caller falls
            // back to its chip/OS affordance instead of a dead player.
            if (!isInAppAsset(path)) {
              return null;
            }
            const normalizedVault = ws.vaultPath
              .replace(/\\/g, "/")
              .replace(/\/+$/, "");
            const absPath = `${normalizedVault}/${path}`;
            return getAssetUrl(absPath);
          }
        : undefined,
      openInSystem: (path: string) => void openInSystem(path),
      showNotice: (message: string, timeoutMs?: number) => {
        usePluginsStore.getState().addNotice(message, timeoutMs);
      },
      materializeRemoteImage: async (
        url: string,
        alt: string,
        notePath: string | null,
      ) => {
        // The one egress path for a remote image: the host's allowlisted
        // fetch, triggered by a user gesture, never by decoration. A host off
        // the list returns no path and the chip says so.
        const [asset] = await materializePasteAssets(notePath, [
          { url, alt: alt || null },
        ]);
        if (asset?.path) return { path: asset.path };
        // The endpoint reports a `warning` only for an eligible asset that
        // failed; no warning means the host was never on the allowlist.
        return {
          error: asset?.warning ? "fetch-failed" : "host-not-allowed",
        };
      },
      getDrawingSvg: async (target: string): Promise<string | null> => {
        // Embeds hand us raw wikilink text (`![[sketch.excalidraw]]`); the tree
        // resolves it to the real file (`sketch.excalidraw.md`) before the
        // native read. Unresolved links stay null and render as a chip.
        const path = resolveLink(target)?.path;
        if (!path) return null;
        const { getDrawingSvgPreview } = await import("../../features/drawing");
        return getDrawingSvgPreview(
          (p: string) => queries.read_drawing({ path: p }).then(expectSuccess),
          path,
        );
      },
      readPreviewText: (path: string) =>
        queries.open_note({ path }).then(expectSuccess),
      classifyEntry: (path: string) =>
        queries.classify_entry({ path }).then(expectSuccess),
      onToggleTask,
      onEditTask: editTaskRow,
      getPluginExtensions,
      subscribePluginExtensions,
      emitLifecycleEvent,
      findLinkTarget: resolveLink,
      revealFolder: ws.revealFolder,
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
    }),
    [
      ws.openNote,
      markTabDirty,
      clearRenameOnOpen,
      getOpenTabIds,
      getOpenTabPaths,
      getTabInfo,
      onActiveNoteChanged,
      onTabStructureChanged,
      onVaultLinksChanged,
      onVaultTreeChanged,
      onIndexingSettled,
      onToggleTask,
      ws.renameNote,
      ws.vaultPath,
      getPluginExtensions,
      subscribePluginExtensions,
      emitLifecycleEvent,
      resolveLink,
      ws.revealFolder,
    ],
  );
}
