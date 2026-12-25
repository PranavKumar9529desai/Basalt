/**
 * Native `BasaltView` factory for `"file-explorer"` (ADR-0149 / ADR-0151).
 * Pulls columnar BTRE bytes from `ctx.app.vault` on visible mount and narrow
 * `app.events` invalidations, owns `openFolders`, and persists it on the leaf.
 */
import type {
  AppHub,
  BasaltView,
  ViewMountContext,
} from "@workspace/app-api";
import type { EndpointTables } from "@workspace/platform";
import { basename, DisposableStore, type LeafMode } from "@workspace/utils/pure";
import { decodeTreeIndex } from "../../features/vault/runtime";
import type { FileSortOrder, FlatTreeNode } from "../../features/vault/types";
import type { FileDragService } from "../../shared/file-dnd/fileDragService";
import type { FileExplorerControllerOptions } from "./FileExplorerController";
import {
  mountFileExplorerView,
  type FileExplorerTreeSource,
  type FileExplorerViewHandle,
} from "./FileExplorerView";

interface WorkspaceLike {
  readonly activeLeaf?: {
    readonly state?: Record<string, unknown>;
    close?(): void;
  } | null;
  readonly leftSplit?: { readonly collapsed?: boolean };
  closeLeaf?(leaf: unknown): void;
}

function readOpenFoldersFromState(state: unknown): string[] | undefined {
  if (!state || typeof state !== "object") return undefined;
  const raw = (state as { openFolders?: unknown }).openFolders;
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((item): item is string => typeof item === "string");
}

function readWorkspaceFromApp(app: AppHub): WorkspaceLike | null {
  const ws = app.workspace;
  return ws && typeof ws === "object" ? (ws as WorkspaceLike) : null;
}

function readActiveNoteFromWorkspace(
  ws: WorkspaceLike | null,
): { path: string; name: string } | null {
  const state = ws?.activeLeaf?.state;
  const path = typeof state?.path === "string" ? state.path : "";
  if (!path) return null;
  const name =
    typeof state?.title === "string" && state.title
      ? state.title
      : basename(path) || path;
  return { path, name };
}

function readFileDragFromApp(app: AppHub): FileDragService | undefined {
  const candidate = (app as { fileDrag?: unknown }).fileDrag;
  return candidate && typeof candidate === "object"
    ? (candidate as FileDragService)
    : undefined;
}

export interface CreateFileExplorerBasaltViewOptions {
  readonly treeSource?: FileExplorerTreeSource;
  readonly getEndpoints?: () => EndpointTables | null;
  readonly onOpenNode?: (node: FlatTreeNode, mode: LeafMode) => void | Promise<unknown>;
  readonly onOpenCreatedNote?: FileExplorerControllerOptions["onOpenCreatedNote"];
  readonly onPathsMoved?: FileExplorerControllerOptions["onPathsMoved"];
  readonly onRenameNode?: FileExplorerControllerOptions["onRenameNode"];
  readonly onRequestDelete?: FileExplorerControllerOptions["onRequestDelete"];
  readonly isBookmarked?: FileExplorerControllerOptions["isBookmarked"];
  readonly onToggleBookmark?: FileExplorerControllerOptions["onToggleBookmark"];
  readonly fileDrag?: FileDragService;
  readonly prefetchMarkdown?: (path: string) => void;
}

export function createFileExplorerBasaltView(
  options: CreateFileExplorerBasaltViewOptions = {},
): BasaltView {
  let handle: FileExplorerViewHandle | null = null;
  let localDisposables: DisposableStore | null = null;
  let isVisible = true;
  let dirtyWhileHidden = false;
  let pullInFlight = false;
  let pullQueued = false;
  let refreshTreeFn: (() => Promise<void>) | null = null;

  return {
    type: "file-explorer",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      const store = new DisposableStore();
      localDisposables = store;
      const app = ctx.app;
      const ws = readWorkspaceFromApp(app);
      const getEndpoints = options.getEndpoints ?? (() => app.endpoints);

      let currentSortOrder = (app.settings.get<string>("fileSortOrder") ??
        "name-asc") as FileSortOrder;
      let currentAutoReveal = Boolean(
        app.settings.get<boolean>("autoRevealActiveFile") ?? false,
      );

      const pullTree = async (): Promise<void> => {
        if (options.treeSource) return;
        if (!isVisible) {
          dirtyWhileHidden = true;
          return;
        }
        if (pullInFlight) {
          pullQueued = true;
          return;
        }
        pullInFlight = true;
        try {
          do {
            pullQueued = false;
            const bytes = await app.vault.getTreeBytes(currentSortOrder);
            const prevVersion = handle?.controller.getTreeIndex().version ?? 0;
            const decoded = decodeTreeIndex(bytes, prevVersion + 1);
            if (decoded.ok) {
              handle?.controller.setTreeIndex(decoded.index);
            } else {
              console.error(
                "[FileExplorerView] getTreeBytes decode failed:",
                decoded.error,
              );
            }
          } while (pullQueued && isVisible && localDisposables === store);
        } catch (err) {
          console.error("[FileExplorerView] getTreeBytes failed:", err);
        } finally {
          pullInFlight = false;
        }
      };
      refreshTreeFn = pullTree;

      handle = mountFileExplorerView(containerEl, {
        vaultPath: app.vault.vaultPath,
        openFolders: readOpenFoldersFromState(ctx.leaf.state) ?? [],
        initialSortOrder: currentSortOrder,
        initialAutoReveal: currentAutoReveal,
        treeSource: options.treeSource,
        fileDrag: options.fileDrag ?? readFileDragFromApp(app),
        prefetchMarkdown: options.prefetchMarkdown,
        getEndpoints,
        getActiveNotePath: () => readActiveNoteFromWorkspace(ws),
        isLeftDockCollapsed: () => Boolean(ws?.leftSplit?.collapsed),
        onOpenNode: options.onOpenNode,
        onOpenCreatedNote: options.onOpenCreatedNote,
        onCloseActiveNote: () => {
          const active = ws?.activeLeaf;
          if (active && ws?.closeLeaf) ws.closeLeaf(active);
          else active?.close?.();
        },
        onPathsMoved: options.onPathsMoved,
        onRenameNode: options.onRenameNode,
        onRefreshTree: () => pullTree(),
        onRequestDelete: options.onRequestDelete,
        isBookmarked: options.isBookmarked,
        onToggleBookmark: options.onToggleBookmark,
        onOpenFoldersChange: (next) => {
          ctx.leaf.setViewState(
            { state: { ...ctx.leaf.state, openFolders: [...next] } },
            { pushHistory: false },
          );
        },
        onSortOrderChange: (order) => {
          currentSortOrder = order;
          void app.settings.set("fileSortOrder", order);
          void pullTree();
        },
        onToggleAutoReveal: (nextValue) => {
          currentAutoReveal = nextValue;
          void app.settings.set("autoRevealActiveFile", nextValue);
        },
        onSubscribeLayout: (listener) =>
          app.events.on("workspace:layout-changed", listener),
        onSubscribeActiveNote: (listener) =>
          app.events.on("workspace:active-note-changed", listener),
      });

      if (ctx.registerViewStateProvider) {
        store.add(
          ctx.registerViewStateProvider({
            getViewState: () => ({
              openFolders: [...(handle?.controller.getOpenFolders() ?? [])],
            }),
          }),
        );
      }

      store.add(
        app.events.on("settings:changed", ({ key, value }) => {
          if (key === "fileSortOrder" && typeof value === "string") {
            currentSortOrder = value as FileSortOrder;
            handle?.controller.setSortOrder(currentSortOrder);
            void pullTree();
          } else if (key === "autoRevealActiveFile") {
            currentAutoReveal = Boolean(value);
            handle?.controller.setAutoReveal(currentAutoReveal);
          }
        }),
      );
      store.add(
        app.events.on("bookmarks:changed", () => {
          handle?.controller.notifyMenuChanged();
        }),
      );

      if (!options.treeSource) {
        store.add(
          app.events.on("vault:changed", (batch) => {
            if (batch.truncated || batch.needsTreeRefresh) {
              void pullTree();
              return;
            }
            const patches = new Map<string, number>();
            for (const change of batch.changes) {
              if (change.kind === "metadata" && change.mtime != null) {
                patches.set(change.path, Number(change.mtime));
              }
            }
            if (patches.size === 0 || !handle) return;
            const current = handle.controller.getTreeIndex();
            const patched = current.patchMetadata(patches);
            if (patched !== current) handle.controller.setTreeIndex(patched);
          }),
        );
        store.add(app.events.on("vault:stage", () => void pullTree()));
        store.add(app.events.on("vault:revalidated", () => void pullTree()));
        store.add(app.events.on("vault:indexing-complete", () => void pullTree()));
        store.add(app.events.on("vault:reset", () => void pullTree()));
        void pullTree();
      }
    },
    updateState(state: unknown): void {
      const nextFolders = readOpenFoldersFromState(state);
      if (nextFolders) handle?.syncFromExternal({ openFolders: nextFolders });
    },
    onShow(): void {
      isVisible = true;
      handle?.onShow();
      if (dirtyWhileHidden) {
        dirtyWhileHidden = false;
        void refreshTreeFn?.();
      }
    },
    onHide(): void {
      isVisible = false;
      handle?.onHide();
    },
    getViewState(): unknown {
      return {
        openFolders: [...(handle?.controller.getOpenFolders() ?? [])],
      };
    },
    dispose(): void {
      refreshTreeFn = null;
      localDisposables?.dispose();
      localDisposables = null;
      handle?.destroy();
      handle = null;
    },
  };
}
