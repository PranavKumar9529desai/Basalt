import type { PastedImageData, ViewServices } from "@workspace/views";
import { convertFileSrc, invoke } from "@workspace/platform";
import { useCallback, useMemo } from "react";

import {
  editorControllerRegistry,
  pluginRuntime,
  type ExtensionSpec,
} from "../../features/editor";
import { commandService } from "@workspace/commands";
import { isInAppAsset, stemOf } from "@workspace/ui";

import { usePluginsStore, pluginEventBus } from "../../features/plugins";
import { useTabsStore } from "../../features/tabs";
import { useSearchStore } from "../../features/search";
import { getSetting, useSettingsStore } from "../../features/settings";
import { editTaskRow, toggleTaskRow } from "../../features/tasks";
import { clipboardService } from "../services/clipboardService";
import { appEventBridge } from "../events";
import type { FlatTreeNode } from "../../features/vault";
import {
  getWorkspaceGraphState,
  setWorkspaceGraphState,
} from "./workspacePersistence";
import { openInSystem } from "../actions/openEntry";
import type { WorkspaceShellState } from "../types/workspaceShellState";

function stemMatch(
  treeNodes: FlatTreeNode[] | undefined,
  stem: string,
): FlatTreeNode | null {
  if (!treeNodes) return null;
  const wanted = stem.toLowerCase();
  let exactMatch: FlatTreeNode | null = null;
  let exactCount = 0;
  let matchedByStem: FlatTreeNode | null = null;
  let stemCount = 0;

  for (const node of treeNodes) {
    if (node.kind !== "file") continue;
    const nodeStem = stemOf(node.name);

    if (node.name.toLowerCase() === wanted) {
      exactMatch = node;
      exactCount++;
    } else if (nodeStem.toLowerCase() === wanted) {
      matchedByStem = node;
      stemCount++;
    }
  }

  if (exactCount === 1) return exactMatch;
  if (exactCount > 1) return null;
  if (stemCount === 1) return matchedByStem;
  return null;
}

function resolveEmbedTarget(
  target: string,
  treeNodes: FlatTreeNode[] | undefined,
): string | null {
  const path = target.replace(/\\/g, "/");
  if (
    !path ||
    path.startsWith("/") ||
    /^[a-zA-Z]:\//.test(path) ||
    path.split("/").some((part) => part === "." || part === "..")
  ) {
    return null;
  }
  return stemMatch(treeNodes, path)?.path ?? path;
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
  const markTabDirty = useTabsStore((s) => s.markTabDirty);
  const openPinned = useTabsStore((s) => s.openPinned);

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

        const { clearTaskQueryCache, refreshTaskQueryWidgets } =
          await import("@workspace/editor");
        clearTaskQueryCache();
        refreshTaskQueryWidgets();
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
      activeNote: ws.activeNote,
      getOpenTabIds,
      getOpenTabPaths,
      getTabInfo,
      onTabStructureChanged,
      onFileChanged: (handler) =>
        appEventBridge.subscribe("vault:files-changed", handler),
      getGraphState: getWorkspaceGraphState,
      persistGraphState: setWorkspaceGraphState,
      openPinned,
      openSearch: (query: string) => {
        void useSearchStore.getState().openSearchWithQuery(query);
      },
      getPastePolicy: () => ({
        defaultPasteMode: getSetting("defaultPasteMode"),
        pastedUrlMode: getSetting("pastedUrlMode"),
      }),
      getEditorSettings: () => ({
        tabSize: getSetting("tabSize"),
        autoPairBrackets: getSetting("autoPairBrackets"),
        showLineNumbers: getSetting("showLineNumbers"),
        readableLineLength: getSetting("readableLineLength"),
        showFloatingToolbar: getSetting("showFloatingToolbar") ?? false,
      }),
      onEditorSettingsChanged: (cb) =>
        useSettingsStore.subscribe((state) => {
          cb({
            tabSize: state.values.tabSize as "2" | "4" | "tab",
            autoPairBrackets: state.values.autoPairBrackets as boolean,
            showLineNumbers: state.values.showLineNumbers as boolean,
            readableLineLength: state.values.readableLineLength as boolean,
            showFloatingToolbar: Boolean(state.values.showFloatingToolbar),
          });
        }),
      renameNote: ws.renameNote,
      resolveAsset: ws.vaultPath
        ? (target: string) => {
            const path = resolveEmbedTarget(target, ws.treeNodes);
            if (!path) return null;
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
      getDrawingSvg: async (path: string): Promise<string | null> => {
        const { getDrawingSvgPreview } = await import("../../features/drawing");
        return getDrawingSvgPreview(
          (p: string) =>
            invoke<{ data_json: string }>("read_drawing", { path: p }),
          path,
        );
      },
      onToggleTask,
      onEditTask: editTaskRow,
      getPluginExtensions,
      subscribePluginExtensions,
      emitLifecycleEvent,
      findLinkTarget: ws.findLinkTarget,
      revealFolder: ws.revealFolder,
      readPasteImage: async (): Promise<PastedImageData | null> => {
        const read = await clipboardService.readImage();
        if (!read) return null;
        return read.kind === "encoded"
          ? { kind: "encoded", mime: read.mime, data: read.data }
          : {
              kind: "rgba",
              mime: "image/png",
              data: read.data,
              width: read.width,
              height: read.height,
            };
      },
    }),
    [
      ws.openNote,
      markTabDirty,
      ws.activeNote,
      ws.treeNodes,
      getOpenTabIds,
      getOpenTabPaths,
      getTabInfo,
      onTabStructureChanged,
      onToggleTask,
      openPinned,
      ws.renameNote,
      ws.vaultPath,
      getPluginExtensions,
      subscribePluginExtensions,
      emitLifecycleEvent,
      ws.findLinkTarget,
      ws.revealFolder,
    ],
  );
}
