/**
 * Boot-time native view registrations (ADR-0149 / ADR-0151).
 * Every built-in view is a `BasaltViewDescriptor` backed by a native
 * `createView` factory; heavy feature chunks load lazily on first mount.
 */
import { folderUriFor, IN_APP_ASSET_EXTENSIONS, LEAF_EXTENSIONS } from "@workspace/utils/pure";
import type { BasaltViewDescriptor, ViewFactory } from "@workspace/app-api";
import type { IDisposable } from "@workspace/utils/pure";
import type { KeybindingService } from "@workspace/keybindings/pure";
import type { PickerServices } from "@workspace/ui/components/preview";
import type { ContributionHost } from "../shared/services/ContributionHost";
import type { EditorViewServices } from "../features/editor/types";
import type { GraphSessionServiceLike } from "@workspace/app-api";
import type { App, ViewDescriptorInput } from "../shared/app";
import type { VaultPresentation } from "../shared/app/vaultPresentation";
import {
  getOptionalHostPresentation,
  type HostPresentation,
} from "../shared/app/hostPresentation";
import { openPeriodicNoteAt } from "../shared/hooks/usePeriodicNotes";
import {
  moveEntries,
  openNote,
  renameEntry,
} from "../shared/actions/workspaceActions";
import { createLazyBasaltView } from "./lazyView";
import { ttiMark } from "./tti";
import {
  createVendorViewDescriptors,
  type VendorEscapeRootLoader,
} from "./vendorViews";
import { createCanvasViewDescriptor } from "../features/canvas/runtime";
import type { VendorContextHostServices } from "./vendorContext";
import type { OverlayHost } from "./overlayHost";

export interface BuiltinViewRegistryOptions {
  readonly services: EditorViewServices;
  readonly pickerServices?: PickerServices;
  readonly keymap?: KeybindingService;
  readonly contributions?: ContributionHost;
  readonly getEscapeRoot: VendorEscapeRootLoader;
  readonly overlayHost?: OverlayHost;
  readonly presentation: VaultPresentation;
  readonly hostPresentation?: HostPresentation;
}

const openNoteVoid = (path: string, line?: number): void => {
  void openNote(path, line);
};

export function createBuiltinViewDescriptors(
  options: BuiltinViewRegistryOptions,
): BasaltViewDescriptor[] {
  const { services, pickerServices, keymap, contributions, getEscapeRoot, overlayHost, presentation } = options;
  let editorCommandsLoaded = false;
  const ensureEditorCommands = async (): Promise<void> => {
    if (editorCommandsLoaded || !contributions) return;
    editorCommandsLoaded = true;
    try {
      const mod = await import("../shared/commands/editorCommandContributions");
      mod.contributeEditorCommands(contributions);
      keymap?.reloadPersistence();
    } catch (err) {
      editorCommandsLoaded = false;
      console.error("[registrations] failed to contribute editor commands:", err);
    }
  };

  const descriptors: BasaltViewDescriptor[] = [];

  if (import.meta.env.DEV || __VITE_BENCH__) {
    descriptors.push({
      type: "editor-lens",
      glyph: "gauge",
      name: "EditorLens",
      placement: "both",
      side: "right",
      defaultOpen: false,
      createView: () =>
        createLazyBasaltView("editor-lens", async () => {
          const mod = await import("./views/EditorLens.native");
          return mod.createEditorLensBasaltView();
        }),
    });
  }

  descriptors.push(
    {
      type: "file-explorer",
      glyph: "files",
      name: "Files",
      placement: "both",
      side: "left",
      createView: () =>
        createLazyBasaltView("file-explorer", async () => {
          const mod = await import("./views/FileExplorerBasaltView");
          return mod.createFileExplorerBasaltView({
            presentation,
            onOpenNode: (node, mode) => {
              const targetPath =
                node.kind === "folder" ? folderUriFor(node.path) : node.path;
              return openNote(targetPath, { mode }).catch((err) => {
                console.error("[open] failed:", err);
                return null;
              });
            },
            onOpenCreatedNote: (note) =>
              openNote(note.path, {
                renameOnOpen: note.renameOnOpen,
                mode: note.mode,
              }).catch((err) => {
                console.error("[open] failed:", err);
                return null;
              }),
            onPathsMoved: moveEntries,
            onRenameNode: renameEntry,
            onRequestDelete: (items) => {
              presentation.vaultExplorer
                .getState()
                .requestDelete(
                  items.map((item) => item.path),
                  items.length > 1
                    ? `${items.length} items`
                    : (items[0]?.name ?? "item"),
                );
            },
            isBookmarked: (path) =>
              presentation.bookmarks.service.isPathBookmarked(path),
            onToggleBookmark: (path, type) =>
              presentation.bookmarks.service.toggleBookmarkPath(path, type),
          });
        }),
    },
    {
      type: "search",
      glyph: "search",
      name: "Search",
      placement: "both",
      side: "left",
      createView: () =>
        createLazyBasaltView("search", async () => {
          const mod = await import("../features/search");
          return mod.createSearchBasaltView({
            services,
            onBookmarkSearch: (query) => services.openSearch?.(query),
          });
        }),
    },
    {
      type: "bookmarks",
      glyph: "bookmark",
      name: "Bookmarks",
      placement: "both",
      side: "left",
      createView: () =>
        createLazyBasaltView("bookmarks", async () => {
          const mod = await import("../features/bookmarks");
          return mod.createBookmarksBasaltView({
            services,
            bookmarks: presentation.bookmarks,
            onOpenSearch: (query) => services.openSearch?.(query),
            hasPath: (path) =>
              presentation.vaultTree.store.getState().treeIndex.byPath.has(path),
          });
        }),
    },
    {
      type: "recent-files",
      glyph: "clock",
      name: "Recent files",
      placement: "both",
      side: "left",
      createView: () =>
        createLazyBasaltView("recent-files", async () => {
          const mod = await import("./views/RecentFilesView.native");
          return mod.createRecentFilesBasaltView({
            onOpenNote: (path) => openNoteVoid(path),
            openNote: (path) => openNoteVoid(path),
            views: services.views,
          });
        }),
    },
    {
      type: "backlinks",
      glyph: "links-coming-in",
      name: "Backlinks",
      placement: "both",
      side: "right",
      createView: () =>
        createLazyBasaltView("backlinks", async () => {
          const mod = await import("./views/LinkPanelBasaltViews");
          return mod.createBacklinksBasaltView();
        }),
    },
    {
      type: "outgoing-links",
      glyph: "links-going-out",
      name: "Outgoing links",
      placement: "both",
      side: "right",
      createView: () =>
        createLazyBasaltView("outgoing-links", async () => {
          const mod = await import("./views/LinkPanelBasaltViews");
          return mod.createOutgoingLinksBasaltView();
        }),
    },
    {
      type: "tags",
      glyph: "tags",
      name: "Tags",
      placement: "both",
      side: "right",
      createView: () =>
        createLazyBasaltView("tags", async () => {
          const mod = await import("../features/tags");
          return mod.createTagsBasaltView({ services });
        }),
    },
    {
      type: "empty",
      glyph: "file-text",
      name: "New tab",
      placement: "pane",
      canRename: false,
      canToggleMode: false,
      createView: () =>
        createLazyBasaltView("empty", async () => {
          const mod = await import("./views/EmptyTabView.native");
          return mod.createEmptyTabBasaltView();
        }),
    },
    {
      type: "settings",
      glyph: "settings",
      name: "Settings",
      title: "Settings",
      placement: "pane",
      canRename: false,
      canToggleMode: false,
      createView: (ctx) =>
        createLazyBasaltView("settings", async () => {
          const mod = await import("../features/settings");
          const hostPresentation =
            options.hostPresentation ??
            (ctx.app as App).hostPresentation ??
            getOptionalHostPresentation();
          if (!hostPresentation) {
            throw new Error("Settings view requires host presentation.");
          }
          mod.registerSettingsSections(hostPresentation);
          return mod.createSettingsBasaltView({
            host: hostPresentation,
            keymap,
            getEndpoints: () => ctx.app.endpoints,
          });
        }),
    },
    {
      type: "markdown",
      glyph: "file-text",
      name: "Markdown",
      placement: "both",
      extensions: [...LEAF_EXTENSIONS.markdown],
      dataMode: "text",
      canRename: true,
      canToggleMode: true,
      createView: () =>
        createLazyBasaltView("markdown", async () => {
          const [mod] = await Promise.all([
            import("../features/editor"),
            ensureEditorCommands(),
          ]);
          ttiMark("editor_chunk_loaded");
          return mod.createMarkdownEditorBasaltView({
            services,
            keybindingService: keymap,
          });
        }),
    },
    {
      type: "graph",
      glyph: "git-fork",
      name: "Graph",
      placement: "both",
      idleShedMs: 5 * 60_000,
      createView: (ctx) =>
        createLazyBasaltView("graph", async () => {
          const mod = await import("../features/graph");
          const graphSessions = (ctx.app as unknown as {
            graphSessions?: GraphSessionServiceLike;
          }).graphSessions;
          return mod.createGraphView({
            graphSessions,
            openNote: (path, opts) => services.openNote(path, opts),
            findLinkTarget: (path) => services.findLinkTarget(path),
            revealFolder: services.revealFolder,
            getActiveNote: services.getActiveNote,
            onActiveNoteChanged: services.onActiveNoteChanged,
            onVaultLinksChanged: services.onVaultLinksChanged,
            onIndexingSettled: services.onIndexingSettled,
            scheduleWorkspaceSave: services.scheduleWorkspaceSave,
          });
        }),
    },
    {
      type: "asset",
      glyph: "photo",
      name: "Asset",
      placement: "pane",
      extensions: [...IN_APP_ASSET_EXTENSIONS],
      dataMode: "binary",
      priority: "builtin",
      canRename: false,
      canToggleMode: false,
      createView: () =>
        createLazyBasaltView("asset", async () => {
          const mod = await import("./views/AssetView.native");
          return mod.createAssetViewBasaltView({
            resolveAssetUrl: (path) => services.resolveAsset?.(path) ?? null,
            openInSystem: services.openInSystem,
            openLightbox: (items, index) => {
              presentation.lightbox.getState().openLightbox(
                items.map((item) => ({
                  url: item.url,
                  target: item.target,
                  title: item.title,
                })),
                index,
              );
            },
          });
        }),
    },
    {
      type: "folder",
      glyph: "folder",
      name: "Folder",
      placement: "pane",
      createView: () =>
        createLazyBasaltView("folder", async () => {
          const mod = await import("../features/folder-view");
          return mod.createFolderBasaltView({ services });
        }),
    },
    {
      type: "base",
      glyph: "table",
      name: "Base",
      placement: "both",
      extensions: [...LEAF_EXTENSIONS.bases],
      dataMode: "text",
      canRename: true,
      createView: () =>
        createLazyBasaltView("base", async () => {
          const mod = await import("../features/bases");
          return mod.createBasesView();
        }),
    },
    {
      type: "kanban",
      glyph: "kanban",
      name: "Kanban",
      placement: "both",
      extensions: [...LEAF_EXTENSIONS.kanban],
      dataMode: "text",
      canRename: true,
      createView: () =>
        createLazyBasaltView("kanban", async () => {
          const mod = await import("../features/kanban");
          return mod.createKanbanView();
        }),
    },
    {
      type: "daily-calendar",
      glyph: "calendar-days",
      name: "Calendar",
      placement: "dock",
      side: "right",
      createView: () =>
        createLazyBasaltView("daily-calendar", async () => {
          const mod = await import("../features/calendar");
          return mod.createDailyCalendarBasaltView({
            openDailyNote: (date) =>
              openPeriodicNoteAt("daily", date, openNoteVoid),
            openWeeklyNote: (weekStart) =>
              openPeriodicNoteAt("weekly", weekStart, openNoteVoid),
          });
        }),
    },
    {
      type: "calendar",
      glyph: "calendar-range",
      name: "Calendar",
      placement: "pane",
      extensions: [...LEAF_EXTENSIONS.calendar],
      dataMode: "text",
      canRename: true,
      createView: () =>
        createLazyBasaltView("calendar", async () => {
          const mod = await import("../features/calendar");
          return mod.createEventCalendarView({
            openNote: (path) => services.openNote(path),
          });
        }),
    },
  );

  const hostServices: VendorContextHostServices = {
    openNote: services.openNote,
    findLinkTarget: services.findLinkTarget,
    revealFolder: services.revealFolder,
    resolveAsset: services.resolveAsset,
    getDrawingSvg: services.getDrawingSvg,
    readPreviewText: services.readPreviewText,
    isMermaidTrusted: services.isMermaidTrusted,
    trustMermaidVault: services.trustMermaidVault,
    showNotice: services.showNotice,
    searchNotes: pickerServices?.searchNotes,
    listAssets: pickerServices?.listAssets,
    readPasteImage: services.readPasteImage,
  };
  descriptors.push(
    createCanvasViewDescriptor(() =>
      createLazyBasaltView("canvas", async () => {
        const mod = await import("../features/canvas");
        return mod.createNativeCanvasView(hostServices);
      }),
    ),
    ...createVendorViewDescriptors({
      getEscapeRoot,
      overlayHost,
      hostServices,
    }),
  );

  return descriptors;
}

export type RegisterAppViewsOptions = BuiltinViewRegistryOptions;

/** Register a native `BasaltView` descriptor directly on `app.views`. */
export function registerNativeView(
  app: App,
  view: BasaltViewDescriptor,
): IDisposable {
  return app.views.register({
    ...view,
    title: view.title ?? view.name,
    extensions: view.extensions ? [...view.extensions] : undefined,
    dockable: view.dockable ? [...view.dockable] : undefined,
  });
}

/**
 * Register every built-in native view descriptor on the headless
 * `app.views` registry. No legacy component bridge or React wrapper.
 */
export function registerAppViews(
  app: App,
  options: RegisterAppViewsOptions,
): () => void {
  const disposables: IDisposable[] = [];
  for (const descriptor of createBuiltinViewDescriptors(options)) {
    disposables.push(registerNativeView(app, descriptor));
  }
  return () => {
    for (const disposable of disposables) disposable.dispose();
    disposables.length = 0;
  };
}

export function registerBuiltinViews(
  register: (view: ViewDescriptorInput | BasaltViewDescriptor) => unknown,
  options: BuiltinViewRegistryOptions,
): void {
  for (const descriptor of createBuiltinViewDescriptors(options)) {
    register(descriptor as unknown as ViewDescriptorInput);
  }
}

export type { ViewDescriptorInput, ViewFactory };
