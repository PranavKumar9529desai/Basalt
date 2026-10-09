import type { LeafServices, PastedImageData } from "@workspace/views";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { useCallback, useMemo } from "react";

import { pluginRuntime, type ExtensionSpec } from "../features/editor";
import { commandService } from "@workspace/commands";
import { classifyMediaExtension, extensionOf } from "@workspace/ui";

import { resolveLeafType } from "./resolveLeafType";
import { usePluginsStore } from "../features/plugins";
import { useTabsStore } from "../features/tabs";
import { useSearchStore } from "../features/search";
import { getSetting } from "../features/settings";
import { editTaskRow, toggleTaskRow } from "../features/tasks";
import { clipboardService } from "./clipboardService";
import { pluginEventBus } from "./pluginEventBus";
import type { FlatTreeNode } from "../features/vault";
import { isLinux, mediaUrlForMemo } from "./mediaServer";
import type { AppContextValue } from "./AppProvider";

/**
 * Part E stem resolution: when the target is extension-less (e.g. `asset-png`)
 * Obsidian resolves it by filename across the vault. Returns the unique file
 * whose stem matches, or null when zero/ambiguous.
 */
function stemMatch(
  treeNodes: FlatTreeNode[] | undefined,
  stem: string,
): FlatTreeNode | null {
  if (!treeNodes) return null;
  const wanted = stem.toLowerCase();
  let match: FlatTreeNode | null = null;
  for (const node of treeNodes) {
    if (node.kind !== "file") continue;
    const dot = node.name.lastIndexOf(".");
    const nodeStem = dot > 0 ? node.name.slice(0, dot) : node.name;
    if (nodeStem.toLowerCase() !== wanted) continue;
    if (match) return null; // ambiguous — Obsidian shows a picker
    match = node;
  }
  return match;
}

/**
 * Resolve an embed target to an absolute file path:
 *  - direct `vaultPath/target` join first;
 *  - if that file doesn't exist, fall back to stem lookup (Obsidian behavior:
 *    embeds resolve by filename anywhere in the vault, not just _attachments).
 * Returns null when the target cannot resolve to a real file.
 */
function resolveEmbedTarget(
  target: string,
  vaultPath: string,
  treeNodes: FlatTreeNode[] | undefined,
): string | null {
  const isAbs = target.startsWith("/") || /^[a-zA-Z]:[/\\]/.test(target);
  const direct = isAbs ? target : `${vaultPath.replace(/\\/g, "/")}/${target}`;
  // Always try stem match first for ALL targets — Obsidian resolves embeds
  // by filename anywhere in the vault, not just _attachments.
  const byStem = stemMatch(treeNodes, target);
  if (byStem) return byStem.path;
  // Fallback to direct (for absolute paths or when stem match is ambiguous/missing)
  return direct;
}

/**
 * Builds and memoizes the stable `LeafServices` bag the shell passes to
 * every leaf via `LeafServicesProvider`. Identity is stable across renders
 * so leaves never re-render on keystrokes.
 */
export function useLeafServices(ws: AppContextValue): LeafServices {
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

  const onToggleTask = useCallback(async (path: string, line: number) => {
    const configuredSequence = getSetting("tasksStatusSequence")
      .split(",")
      .map((status) => status.trim())
      .filter(Boolean);
    const statusSequence =
      configuredSequence.length > 0
        ? configuredSequence
        : ["in_progress", "done"];
    const next = await toggleTaskRow(path, line, statusSequence);
    if (next) {
      // Task writes are self-write suppressed at the vault event boundary.
      // Reconcile task widgets explicitly so the next render cannot reuse a
      // pre-toggle query result. Lazy import: @workspace/editor's static
      // graph (CodeMirror vendor) is off the boot path — this path only
      // runs from inside an open editor, where the chunk is already loaded.
      const { clearTaskQueryCache, refreshTaskQueryWidgets } =
        await import("@workspace/editor");
      clearTaskQueryCache();
      refreshTaskQueryWidgets();
    }
    return next;
  }, []);

  const getPluginExtensions = useCallback(() => {
    // Null only before the lazy editor chunk has evaluated — and the sole
    // caller (EditorController) lives in that chunk, so this is exact.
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
      openPinned,
      openSearch: (query: string) => {
        void useSearchStore.getState().openSearchWithQuery(query);
      },
      // Read at call time (not memoized) so paste settings apply to the very
      // next paste after a change without a leaf remount.
      getPastePolicy: () => ({
        defaultPasteMode: getSetting("defaultPasteMode"),
        pastedUrlMode: getSetting("pastedUrlMode"),
      }),
      renameNote: ws.renameNote,
      resolveLeafType,
      resolveAsset: ws.vaultPath
        ? (target: string) => {
            const absPath = resolveEmbedTarget(
              target,
              ws.vaultPath,
              ws.treeNodes,
            );
            if (!absPath) return null; // no broken <img> for unresolvable targets
            if (classifyMediaExtension(extensionOf(absPath)) === "other") {
              return null; // .txt etc → fallback chip (ADR-027), never a broken <img>
            }
            if (isLinux()) return mediaUrlForMemo(absPath); // http://127.0.0.1:PORT/media?path=…
            return convertFileSrc(absPath); // asset:// works on macOS/Windows
          }
        : undefined,
      getDrawingSvg: async (path: string): Promise<string | null> => {
        const { getDrawingSvgPreview } = await import("../features/drawing");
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
      // Read at call time (not memoized) so the drawing canvas's paste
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
