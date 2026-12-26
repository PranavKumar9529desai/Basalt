/**
 * Native imperative Tags dock view (ADR-0149 / ADR-0151).
 * Composes native counts/mutations controllers, records subscription,
 * hygiene footer, toolbar, virtualized tree, browse scope, dialogs, and
 * context menu with zero React.
 */
import { expectSuccess } from "@workspace/platform";
import type { BasaltView, ViewMountContext, ViewServices } from "@workspace/app-api";
import type {
  TagCountsAppLike,
  TagCountsLeafLike,
  TagEntry,
  TagRecord,
} from "../types";
import type { TagTreeSortOrder } from "../lib/tagTree";
import { buildTagRowsModel, type TagRowsModelResult } from "../lib/tagRowsModel";
import { createTagCountsController, type TagCountsController, type TagCountsState } from "../lib/tagCountsController";
import { createTagMutationsController, type TagMutationsController, type TagMutationsState } from "../lib/tagMutationsController";
import { TagHygienePuller } from "../lib/tagHygienePuller";
import { TagRecordsBridge } from "../lib/tagRecordsBridge";
import { mountTagToolbar, type TagToolbarHandle } from "./TagToolbar.native";
import { mountTagTree, type TagTreeCallbacks, type TagTreeHandle } from "./TagTreeNative";
import { mountTagHygieneFooter, type TagHygieneFooterHandle } from "./TagHygieneFooter.native";
import { mountTagDialogs, type TagDialogsHandle } from "./TagDialogs.native";
import { mountTagContextMenu, type TagContextMenuHandle } from "./TagRowContextMenu.native";
import { mountTagBrowseView, type TagBrowseViewHandle } from "./TagBrowseView.native";
import { mountTagsFilter } from "./TagsViewFilter";
export interface TagsViewProps {
  app?: TagCountsAppLike | null;
  leaf?: TagCountsLeafLike | null;
  services?: ViewServices;
}
export interface TagsViewHandle {
  readonly element: HTMLElement;
  update(next: TagsViewProps): void;
  destroy(): void;
}
interface BrowseState {
  readonly tag: string | null;
  readonly notes: string[];
}
const INITIAL_MUTATIONS: TagMutationsState = Object.freeze({
  renamingTag: null,
  renameValue: "",
  clashModal: null,
  deletingTag: null,
  renamePlan: null,
  canUndo: false,
});
export function mountTagsView(
  containerEl: HTMLElement,
  initialProps: TagsViewProps,
): TagsViewHandle {
  let app = initialProps.app ?? null;
  let leaf = initialProps.leaf ?? null;
  let services = initialProps.services;
  let disposed = false;

  const root = document.createElement("div");
  root.className = "flex flex-col h-full bg-[var(--sat-surface-2)] overflow-hidden";
  containerEl.appendChild(root);

  const headerHost = document.createElement("div");
  headerHost.className = "flex h-8 shrink-0 items-center justify-center px-2";
  const treeHost = document.createElement("div");
  treeHost.className = "flex min-h-0 flex-1 flex-col";

  let countsController: TagCountsController | null = null;
  let countsState: TagCountsState = {
    counts: null,
    loading: false,
    stale: false,
    error: null,
    revision: 0,
    visible: leaf ? leaf.isVisible() : true,
  };
  let mutationState: TagMutationsState = INITIAL_MUTATIONS;
  let records: Record<string, TagRecord> = {};
  let error: string | null = null;
  let browse: BrowseState | null = null;
  let shownBrowse: BrowseState | null = null;
  let browseHandle: TagBrowseViewHandle | null = null;
  let filter = "";
  let searchOpen = false;
  let singletonOnly = false;
  let collapsed = new Set<string>();
  let sortOrder: TagTreeSortOrder = "count-desc";
  let showNested = true;
  let pinnedCollapsed = false;
  let untaggedCount = 0;
  let hygiene: { tags: number; singletons: number } | null = null;
  let currentRows: TagRowsModelResult = { rows: [], expandableTags: [] };

  const mutations: TagMutationsController = createTagMutationsController({
    getTags: () => countsState.counts,
    getQueries: () => {
      const endpoints = app?.endpoints ?? services?.endpoints;
      if (!endpoints) throw new Error("Tags view requires endpoints");
      return endpoints.queries;
    },
    onChanged: () => countsController?.refresh(),
    onError: (message) => {
      error = message;
      render();
    },
    onChange: () => {
      mutationState = mutations.getState();
      render();
    },
  });

  const toolbar: TagToolbarHandle = mountTagToolbar(
    headerHost,
    {
      sortOrder,
      showNested,
      expandLabel: "Collapse all",
      canUndo: false,
      searchOpen,
      hasFilter: false,
    },
    {
      onSortChange: (order) => {
        sortOrder = order;
        render();
      },
      onToggleNested: () => {
        showNested = !showNested;
        render();
      },
      onToggleExpand: () => {
        const anyExpanded = currentRows.expandableTags.some(
          (id) => !collapsed.has(id),
        );
        collapsed = anyExpanded
          ? new Set(currentRows.expandableTags)
          : new Set();
        render();
      },
      onUndo: () => void mutations.undoRename(),
      onToggleSearch: () => {
        searchOpen = !searchOpen;
        if (!searchOpen) filter = "";
        render();
      },
    },
  );

  const treeCallbacks: TagTreeCallbacks = {
    onToggleCollapse: (full) => {
      const next = new Set(collapsed);
      if (next.has(full)) next.delete(full);
      else next.add(full);
      collapsed = next;
      render();
    },
    onToggleSection: () => {
      pinnedCollapsed = !pinnedCollapsed;
      render();
    },
    onRenameValueChange: (value) => mutations.setRenameValue(value),
    onRenameCommit: () => void mutations.commitRename(),
    onRenameCancel: () => mutations.cancelRename(),
    onTogglePinned: (full) => {
      const service = recordsBridge.getService();
      if (service) void service.togglePinned(full);
    },
    onBrowse: (full, includeDescendants) =>
      void openScope(full, includeDescendants),
    onClearFilter: () => {
      filter = "";
      singletonOnly = false;
      render();
    },
  };
  const tree: TagTreeHandle = mountTagTree(treeHost, treeCallbacks);

  const footer: TagHygieneFooterHandle = mountTagHygieneFooter(
    root,
    {
      untaggedCount,
      singletonsCount: 0,
      totalTagsCount: 0,
      singletonOnly,
    },
    {
      onOpenUntagged: () => void openScope(null),
      onToggleSingletonOnly: () => {
        singletonOnly = !singletonOnly;
        render();
      },
    },
  );

  const dialogs: TagDialogsHandle = mountTagDialogs({
    onClashDismiss: () => mutations.setClashModal(null),
    onMerge: () => void mutations.confirmMerge(),
    onRenameDismiss: () => mutations.setRenamePlan(null),
    onRenameConfirm: () => void mutations.applyRename(),
    onDeleteDismiss: () => mutations.setDeletingTag(null),
    onDeleteConfirm: () => void mutations.confirmDelete(),
  });

  const contextMenu: TagContextMenuHandle = mountTagContextMenu({
    onRename: (full) => mutations.startRename(full),
    onDelete: (full) => mutations.setDeletingTag(full),
    onBrowse: (full) => {
      const row = currentRows.rows.find(
        (item) => item.kind === "tag" && item.node.full === full,
      );
      void openScope(
        full,
        row?.kind === "tag" ? row.includeDescendants : false,
      );
    },
    onSearch: (full) => services?.openSearch?.(`tag:${full}`),
    onColor: (full, color) => {
      const service = recordsBridge.getService();
      if (service) void service.setColor(full, color);
    },
    onTogglePinned: (full) => {
      const service = recordsBridge.getService();
      if (service) void service.togglePinned(full);
    },
  });

  const onTreeContextMenu = (raw: Event): void => {
    const event = raw as MouseEvent;
    const target = (event.target as HTMLElement | null)?.closest(
      "[data-tag-key]",
    ) as HTMLElement | null;
    if (!target) return;
    event.preventDefault();
    const full = target.getAttribute("data-tag-key");
    if (!full) return;
    const pinned = target.hasAttribute("data-pinned");
    const row = currentRows.rows.find(
      (item) =>
        item.kind === "tag" &&
        item.node.full === full &&
        item.pinned === pinned,
    );
    contextMenu.open(
      {
        full,
        pinned,
        canRename: Boolean(row?.kind === "tag" && row.node.entry),
      },
      event.clientX,
      event.clientY,
    );
  };
  treeHost.addEventListener("contextmenu", onTreeContextMenu);

  const filterField = mountTagsFilter(root, treeHost, {
    onValueChange: (value) => {
      if (disposed || value === filter) return;
      filter = value;
      render();
    },
    onEscape: () => {
      searchOpen = false;
      filter = "";
      render();
    },
    onClear: () => {
      if (disposed || filter === "") return;
      filter = "";
      render();
    },
  });

  const queryEndpoints = () => app?.endpoints ?? services?.endpoints;

  const recordsBridge = new TagRecordsBridge(
    () => app,
    () => countsState.visible,
    {
      onSnapshot: (next) => {
        records = next;
        render();
      },
    },
  );
  const loadRecords = (): void => recordsBridge.load();
  const setupRecords = (): void => recordsBridge.attach();

  const hygienePuller = new TagHygienePuller(
    () => {
      const endpoints = queryEndpoints();
      if (!endpoints) throw new Error("Tags view requires endpoints");
      return endpoints.queries.get_tag_hygiene();
    },
    (result) => {
      if (disposed) return;
      hygiene = { tags: result.tags, singletons: result.singletons };
      if (typeof result.untagged === "number") {
        untaggedCount = Number(result.untagged);
      }
      render();
    },
  );

  const openScope = async (
    tag: string | null,
    includeDescendants = false,
  ): Promise<void> => {
    try {
      const endpoints = queryEndpoints();
      if (!endpoints) throw new Error("Tags view requires endpoints");
      const notes: string[] =
        tag === null
          ? await endpoints.queries.get_untagged_notes().then(expectSuccess)
          : await endpoints.queries
              .get_tag_notes({
                tag,
                include_descendants: includeDescendants,
              })
              .then(expectSuccess);
      if (disposed) return;
      browse = { tag, notes };
      render();
    } catch (err) {
      if (disposed) return;
      error = String(err);
      render();
    }
  };

  const handleCountsChange = (): void => {
    if (disposed || !countsController) return;
    const wasVisible = countsState.visible;
    countsState = countsController.getState();
    if (countsState.visible && !wasVisible) loadRecords();
    render();
  };

  const teardownControllers = (): void => {
    countsController?.dispose();
    countsController = null;
    recordsBridge.detach();
  };

  const startControllers = (): void => {
    teardownControllers();
    mutationState = mutations.getState();
    setupRecords();
    countsController = createTagCountsController({
      app,
      leaf,
      transport: app?.directTransport,
      onChange: handleCountsChange,
    });
    countsState = countsController.getState();
    render();
    countsController.start();
    loadRecords();
  };

  const ensureBrowse = (): void => {
    if (shownBrowse === browse && browseHandle) return;
    if (browseHandle) {
      browseHandle.destroy();
      browseHandle = null;
    }
    shownBrowse = browse;
    if (!browse) return;
    root.replaceChildren();
    root.removeAttribute("aria-busy");
    const currentBrowse = browse;
    browseHandle = mountTagBrowseView(root, {
      tag: currentBrowse.tag,
      notes: currentBrowse.notes,
      onBack: () => {
        browse = null;
        render();
      },
      onOpenScope: (tag) => void openScope(tag, true),
      onOpen: (path) => {
        void services?.openNote(path);
      },
    });
  };

  const renderMain = (): void => {
    if (browseHandle) {
      browseHandle.destroy();
      browseHandle = null;
    }
    shownBrowse = null;
    if (headerHost.parentElement !== root) {
      root.replaceChildren(headerHost, treeHost, footer.element);
    }
    root.setAttribute(
      "aria-busy",
      String(countsState.loading || countsState.stale),
    );
    const tags: TagEntry[] | null = countsState.counts;
    const model = buildTagRowsModel({
      tags,
      records,
      filter,
      singletonOnly,
      sortOrder,
      collapsed,
      showNested,
      pinnedCollapsed,
    });
    currentRows = model;
    const expandLabel: "Collapse all" | "Expand all" = model.expandableTags.some(
      (id) => !collapsed.has(id),
    )
      ? "Collapse all"
      : "Expand all";
    const tagsExist = Boolean(tags && tags.length > 0);
    const showFilter = searchOpen && tagsExist;

    toolbar.sync({
      sortOrder,
      showNested,
      expandLabel,
      canUndo: mutationState.canUndo,
      searchOpen,
      hasFilter: filter.length > 0,
    });
    filterField.sync(showFilter, filter);

    const untagged = untaggedCount;
    const singletons = hygiene?.singletons ?? 0;
    footer.sync({
      untaggedCount: untagged,
      singletonsCount: singletons,
      totalTagsCount: hygiene?.tags ?? tags?.length ?? 0,
      singletonOnly,
    });
    tree.render({
      rows: model.rows,
      isLoading: countsState.loading,
      hasTags: tagsExist,
      shownError: error ?? countsState.error,
      filter,
      records,
      renamingTag: mutationState.renamingTag,
      renameValue: mutationState.renameValue,
      sortOrder,
    });

    dialogs.sync({
      clash: mutationState.clashModal,
      renamePlan: mutationState.renamePlan,
      deletingTag: mutationState.deletingTag,
    });

    loadRecords();
    if (countsState.visible) hygienePuller.pull(countsState.revision);
    else hygienePuller.reset();
  };

  const render = (): void => {
    if (disposed) return;
    if (browse) {
      filterField.detach();
      ensureBrowse();
      return;
    }
    renderMain();
  };

  startControllers();
  if (browse) render();

  return {
    element: root,
    update(next) {
      if (disposed) return;
      const nextApp = next.app ?? null;
      const nextLeaf = next.leaf ?? null;
      services = next.services ?? services;
      if (nextApp !== app || nextLeaf !== leaf) {
        app = nextApp;
        leaf = nextLeaf;
        browse = null;
        error = null;
        hygienePuller.reset();
        startControllers();
        render();
        return;
      }
      render();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      hygienePuller.dispose();
      treeHost.removeEventListener("contextmenu", onTreeContextMenu);
      filterField.destroy();
      browseHandle?.destroy();
      browseHandle = null;
      tree.destroy();
      toolbar.destroy();
      footer.destroy();
      dialogs.destroy();
      contextMenu.destroy();
      mutations.dispose();
      teardownControllers();
      root.remove();
    },
  };
}

/** Native `BasaltView` for the right-dock Tags section. */
export function createTagsBasaltView(options: {
  readonly services: ViewServices;
}): BasaltView {
  let handle: TagsViewHandle | null = null;
  return {
    type: "tags",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      handle = mountTagsView(containerEl, {
        app: ctx.app as unknown as TagCountsAppLike,
        leaf: ctx.leaf as unknown as TagCountsLeafLike,
        services: options.services,
      });
    },
    dispose(): void {
      handle?.destroy();
      handle = null;
    },
  };
}
