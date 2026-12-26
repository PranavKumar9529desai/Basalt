import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  bindShow,
  bindText,
} from "@workspace/ui/lib/dom-signals";
import {
  DisposableStore,
  signal,
} from "@workspace/utils/pure";
import type { BasaltView, ViewLeafHistory, ViewMountContext, ViewServices } from "@workspace/app-api";
import { createFolderViewActions } from "../../lib/folderActions";
import { createFolderDataSource } from "../../lib/folderDataSource";
import { createFolderSelection } from "../../lib/folderSelection";
import { createMarkdownThumbnailRuntime } from "../../lib/markdownThumbnail";
import type {
  FolderPathRow,
  FolderViewLayout,
  FolderViewResult,
  FolderViewSort,
} from "../../types";
import type { FolderBodyHandle, FolderBodyOptions } from "./folderBodyTypes";
import { mountFolderCardsBody } from "./folderCardsBody";
import { mountFolderEntryDialogs } from "./folderEntryDialogs";
import { mountFolderEntryMenu } from "./folderEntryMenu";
import { mountFolderListBody } from "./folderListBody";
import { mountFolderToolbar } from "./folderToolbar";

const DEFAULT_SORT: FolderViewSort = Object.freeze({ field: "name", direction: "asc" });

export interface FolderViewTabLike {
  readonly id: string;
  readonly path: string;
  readonly title?: string;
  readonly viewType?: string;
  readonly docEpoch?: number;
}

export interface MountFolderViewOptions {
  readonly container: HTMLElement;
  readonly leafId: string;
  readonly tab: FolderViewTabLike;
  readonly leaf?: ViewLeafHistory;
  readonly services?: ViewServices;
}

export interface FolderViewHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

function sortOf(result: FolderViewResult | null): FolderViewSort {
  return result?.state.sort ?? DEFAULT_SORT;
}

function layoutOf(result: FolderViewResult | null): FolderViewLayout {
  return result?.state.layout ?? "cards";
}

/** Mount the native imperative Folder View surface into `container`. */
export function mountFolderView(
  options: MountFolderViewOptions,
): FolderViewHandle {
  const { container, tab } = options;
  const disposables = new DisposableStore();
  const services = options.services;
  if (!services) {
    throw new Error("FolderView requires view services");
  }
  let destroyed = false;

  const notice = signal<string | null>(null);
  const dragNotice = signal<string | null>(null);

  const endpoints = services.endpoints;
  if (!endpoints) throw new Error("FolderView requires view service endpoints");
  const data = createFolderDataSource({
    folderUri: tab.path,
    endpoints: endpoints.queries,
    services,
  });
  const actions = createFolderViewActions({
    tabId: tab.id,
    tabPath: tab.path,
    refresh: () => data.refresh(),
    services,
  });
  const selection = createFolderSelection({
    getEntries: () => data.items.get(),
    getTotalCount: () => data.totalCount.get(),
    getEntryAt: (index) => data.getEntryAt(index),
    ensureRange: (start, end) => data.ensureRange(start, end),
    fetchAllPaths: () => data.fetchFullOrder(),
    indexForPath: (path) => data.indexForPath(path),
    tab: { id: tab.id, path: tab.path },
    deleteEntry: (path) => actions.deleteEntry(path),
    refresh: () => data.refresh(),
    onError: (message) => notice.set(message),
    openEntry: (entry, event) => actions.openEntry(entry, event),
    services,
  });
  const thumbnailRuntime = createMarkdownThumbnailRuntime();
  disposables.add(() => data.dispose());
  disposables.add(() => selection.dispose());
  disposables.add(() => thumbnailRuntime.dispose());

  const section = document.createElement("section");
  section.setAttribute("aria-label", "Folder contents");
  section.className = "flex h-full min-h-0 flex-col bg-[var(--sat-surface-1)]";
  container.appendChild(section);

  const folderRows = (): FolderPathRow[] =>
    data.items
      .get()
      .filter((entry) => entry.is_folder)
      .map((entry) => ({ path: entry.path, is_folder: true }));

  const setNotice = (message: string | null) => {
    if (!destroyed) notice.set(message);
  };

  const handleManualReorder = (nextPaths: string[]) => {
    const sort = sortOf(data.result.get());
    if (sort.field !== "manual") {
      dragNotice.set(
        "Switched sort to Manual order to preserve your arrangement.",
      );
      void data
        .patch({
          sort: { field: "manual", direction: "asc" },
          manual_order: nextPaths,
        })
        .catch((error: unknown) => setNotice(String(error)));
      return;
    }
    void data
      .patch({ manual_order: nextPaths })
      .catch((error: unknown) => setNotice(String(error)));
  };

  const handleSortChange = (
    nextSort: FolderViewSort,
    manualOrder?: readonly string[],
  ) => {
    const payload =
      nextSort.field === "manual"
        ? {
            sort: nextSort,
            manual_order:
              manualOrder !== undefined
                ? [...manualOrder]
                : data.items.get().map((entry) => entry.path),
          }
        : { sort: nextSort };
    void data
      .patch(payload)
      .catch((error: unknown) => setNotice(String(error)));
  };

  const toolbar = mountFolderToolbar({
    folderPath: data.folderPath,
    totalCount: 0,
    search: "",
    layout: "cards",
    sort: { ...DEFAULT_SORT },
    foldersFirst: true,
    leaf: options.leaf,
    currentOrder: () => data.items.get().map((entry) => entry.path),
    onSearch: (value) => data.setSearch(value),
    onLayoutChange: (layout) => {
      void data
        .patch({ layout })
        .catch((error: unknown) => setNotice(String(error)));
    },
    onSortChange: handleSortChange,
    onToggleFoldersFirst: () => {
      const current = data.result.get()?.state.folders_first ?? true;
      void data
        .patch({ folders_first: !current })
        .catch((error: unknown) => setNotice(String(error)));
    },
    onReset: async () => {
      dragNotice.set(null);
      await data.reset();
    },
    onRefresh: () => data.refresh(),
    onNavigateFolder: (folderUri, event) =>
      actions.navigateFolder(folderUri, event),
    onCreateNote: () => actions.createNoteInFolder(),
    onCreateFolder: (name) => actions.createSubfolder(name),
    onRevealFolder: services?.revealFolder
      ? (path) => services.revealFolder?.(path)
      : undefined,
    onNotice: (message) => setNotice(message),
    selection: {
      getSelectedPaths: () => selection.selectedPaths.get(),
      getRows: () => data.items.get(),
      listFolders: () => services?.listFolders?.(),
      onMove: (sourcePaths, folderPath) => {
        void selection.moveToFolder(sourcePaths, folderPath);
      },
      onDelete: () => {
        void selection.deleteSelected();
      },
      onClear: () => selection.clear(),
      onSelectAll: () => {
        void selection.selectAll();
      },
    },
  });
  section.appendChild(toolbar.element);

  const dragNoticeEl = document.createElement("output");
  dragNoticeEl.className =
    "flex shrink-0 items-center justify-between gap-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1 sat-type-compact text-[var(--sat-text-secondary)]";
  const dragNoticeText = document.createElement("span");
  const dismissDragBtn: VanillaControl<VanillaButtonOptions> =
    mountVanillaButton({
      type: "button",
      className:
        "inline-flex h-6 items-center rounded-[var(--sat-radius-md)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
      onClick: () => dragNotice.set(null),
    });
  dismissDragBtn.element.textContent = "Dismiss";
  dragNoticeEl.append(dragNoticeText, dismissDragBtn.element);
  section.appendChild(dragNoticeEl);
  bindText(dragNoticeText, dragNotice, disposables);
  bindShow(
    dragNoticeEl,
    () => dragNotice.get() !== null && dragNotice.get() !== "",
    disposables,
  );

  const noticeEl = document.createElement("div");
  noticeEl.className =
    "shrink-0 border-b border-[var(--sat-state-warning)]/30 px-3 py-1 sat-type-compact text-[var(--sat-state-warning)]";
  section.appendChild(noticeEl);
  bindText(noticeEl, notice, disposables);
  bindShow(noticeEl, () => notice.get() !== null, disposables);

  const errorEl = document.createElement("div");
  errorEl.className =
    "shrink-0 border-b border-[var(--sat-state-danger)]/30 px-3 py-2 sat-type-compact text-[var(--sat-state-danger)]";
  section.appendChild(errorEl);
  bindText(errorEl, data.error, disposables);
  bindShow(errorEl, () => data.error.get() !== null, disposables);

  const loadingEl = document.createElement("div");
  loadingEl.className = "min-h-0 flex-1";
  loadingEl.setAttribute("aria-label", "Loading folder");
  section.appendChild(loadingEl);

  const bodyHost = document.createElement("div");
  bodyHost.className = "min-h-0 flex-1";
  section.appendChild(bodyHost);

  const bodyOptions: FolderBodyOptions = {
    data,
    selection,
    folderPath: data.folderPath,
    thumbnailRuntime,
    onOpenEntry: (entry, event, index) =>
      selection.openRow(entry, event, index),
    onExtendSelection: (target, anchor) => {
      void selection.extendSelectionTo(target, anchor);
    },
    onOpenMenu: (entry, anchor) => entryMenu.open(entry, anchor),
    onRefresh: () => data.refresh(),
    onReorder: handleManualReorder,
    onMoveToFolder: (sourcePath, targetFolderPath) => {
      void actions
        .moveToFolder(sourcePath, targetFolderPath)
        .catch((error: unknown) => setNotice(String(error)));
    },
    onMoveSelectedToFolder: (sourcePaths, targetFolderPath) => {
      void selection.moveToFolder(sourcePaths, targetFolderPath);
    },
    onCreateNoteInFolder: (folderPath) => {
      void actions
        .createNoteInFolder(folderPath)
        .catch((error: unknown) => setNotice(String(error)));
    },
    onVisibleRangeChange: (start, end) => data.ensureRange(start, end),
    onNotice: (message) => {
      if (message) setNotice(message);
    },
    services,
  };

  const entryMenu = mountFolderEntryMenu({
    getFolderRows: folderRows,
    listFolders: () => services?.listFolders?.(),
    onOpenTarget: (path, mode) => actions.openTarget(path, mode),
    onRename: (entry) => selection.rename(entry),
    onDuplicate: (entry) => {
      void actions
        .duplicateEntry(entry.path)
        .catch((error: unknown) => setNotice(String(error)));
    },
    onMoveToFolder: (sourcePath, targetFolderPath) => {
      void actions
        .moveToFolder(sourcePath, targetFolderPath)
        .catch((error: unknown) => setNotice(String(error)));
    },
    onRevealFolder: services?.revealFolder
      ? (path) => services.revealFolder?.(path)
      : undefined,
    onDelete: (entry) => {
      void selection.deleteRow(entry);
    },
  });
  disposables.add(() => entryMenu.destroy());

  const dialogs = mountFolderEntryDialogs({
    onRenameValueChange: selection.setRenameValue,
    onSubmitRename: () => {
      void selection.submitRename();
    },
    onConfirmDelete: () => {
      void selection.confirmDelete();
    },
    onClose: selection.closeDialog,
  });
  disposables.add(() => dialogs.destroy());
  disposables.add(selection.dialog.subscribe((next) => dialogs.update(next)));

  let body: FolderBodyHandle | null = null;
  let bodyLayout: FolderViewLayout | null = null;

  const destroyBody = () => {
    body?.destroy();
    body = null;
    bodyLayout = null;
  };

  const syncBody = () => {
    if (destroyed) return;
    const result = data.result.get();
    const loading = data.loading.get() && !result;
    loadingEl.hidden = !loading;
    bodyHost.hidden = loading;
    if (loading) {
      destroyBody();
      return;
    }
    const layout = layoutOf(result);
    if (body && bodyLayout === layout) return;
    destroyBody();
    body =
      layout === "list"
        ? mountFolderListBody(bodyHost, bodyOptions)
        : mountFolderCardsBody(bodyHost, bodyOptions);
    bodyLayout = layout;
  };

  const syncToolbar = () => {
    if (destroyed) return;
    const result = data.result.get();
    toolbar.update({
      folderPath: result?.folder_path ?? data.folderPath,
      totalCount: result?.total_count ?? data.items.get().length,
      search: data.search.get(),
      layout: layoutOf(result),
      sort: sortOf(result),
      foldersFirst: result?.state.folders_first ?? true,
    });
  };

  disposables.add(data.result.subscribe(syncBody));
  disposables.add(data.loading.subscribe(syncBody));
  disposables.add(data.result.subscribe(syncToolbar));
  disposables.add(data.items.subscribe(syncToolbar));
  disposables.add(data.search.subscribe(syncToolbar));
  disposables.add(
    selection.selectedPaths.subscribe(() => toolbar.syncSelection()),
  );
  disposables.addEventListener(section, "keydown", (event) => {
    selection.handleKeyDown(event as KeyboardEvent);
  });
  disposables.add(() => destroyBody());
  disposables.add(() => dismissDragBtn.destroy());
  disposables.add(() => toolbar.destroy());

  syncBody();
  syncToolbar();
  toolbar.syncSelection();

  return {
    element: section,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposeOrder();
    },
  };

  function disposeOrder() {
    destroyBody();
    disposables.dispose();
    section.remove();
  }
}

/** Native `BasaltView` for the `folder://` leaf. */
export function createFolderBasaltView(options: {
  readonly services: ViewServices;
}): BasaltView {
  let handle: FolderViewHandle | null = null;
  let mountedContainer: HTMLElement | null = null;
  let mountedCtx: ViewMountContext | null = null;
  let currentTab: FolderViewTabLike | null = null;

  const mountFor = (ctx: ViewMountContext, tab: FolderViewTabLike): void => {
    if (!mountedContainer) return;
    handle?.destroy();
    handle = mountFolderView({
      container: mountedContainer,
      leafId: ctx.leaf.id,
      tab,
      leaf: ctx.leaf,
      services: options.services,
    });
    currentTab = tab;
  };

  return {
    type: "folder",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      mountedContainer = containerEl;
      mountedCtx = ctx;
      const state = ctx.leaf.state;
      const path = typeof state.path === "string" ? state.path : "";
      mountFor(ctx, {
        id: ctx.leaf.id,
        path: path || `folder://`,
        title: typeof state.title === "string" ? state.title : path,
        viewType: "folder",
      });
    },
    updateState(state: unknown): void {
      if (!mountedCtx) return;
      const record =
        state && typeof state === "object"
          ? (state as Record<string, unknown>)
          : {};
      const path = typeof record.path === "string" ? record.path : "";
      if (!path || path === currentTab?.path) return;
      mountFor(mountedCtx, {
        id: mountedCtx.leaf.id,
        path,
        title: typeof record.title === "string" ? record.title : path,
        viewType: "folder",
      });
    },
    dispose(): void {
      handle?.destroy();
      handle = null;
      mountedCtx = null;
      mountedContainer = null;
      currentTab = null;
    },
  };
}
