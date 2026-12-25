import type { BasaltView, ViewMountContext, ViewServices } from "@workspace/app-api";
import {
  mountVanillaMenu,
  type VanillaMenu,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  bindVirtualList,
  type VirtualListHandle,
} from "@workspace/ui/lib/dom-signals-virtual";
import {
  DisposableStore,
  computed,
  effect,
  signal,
} from "@workspace/utils/pure";
import type { VirtualItem } from "@tanstack/virtual-core";

import type { SearchStore } from "../lib/searchController";
import {
  INITIAL_DOCK_SEARCH_STATE,
  readDockSearchState,
  sortDockResults,
  type DockSearchViewState,
} from "../lib/dockSearchState";
import { buildDockSearchRows, countMatchRows } from "../lib/resultRows";
import type { DockSearchRow } from "../lib/resultRows";
import type {
  FileMatch,
  SearchAppLike,
  SearchChangeBatch,
  SearchOptions,
  SearchSortOrder,
} from "../types";
import {
  mountDockSearchChrome,
  type DockSearchChromeState,
} from "./DockSearchChrome.native";
import { renderDockRow, type DockRowRenderHandle } from "./DockSearchRows.native";
import type { ViewRegistryLike } from "../lib/leafIcon";

export interface DockSearchHandle {
  readonly element: HTMLDivElement;
  destroy(): void;
}

export interface MountDockSearchOptions {
  onOpenNote: (path: string, line?: number) => void;
  onBookmarkSearch?: (query: string) => void;
  app?: SearchAppLike | null;
  views?: ViewRegistryLike;
}

interface EventSourceLike {
  on(topic: string, listener: (payload: never) => void): unknown;
}

function asCleanup(result: unknown): (() => void) | null {
  if (typeof result === "function") return result as () => void;
  if (
    result &&
    typeof result === "object" &&
    "dispose" in result &&
    typeof (result as { dispose: unknown }).dispose === "function"
  ) {
    return () => (result as { dispose: () => void }).dispose();
  }
  return null;
}

/** Mount the native Search dock into `containerEl`. */
export function mountDockSearch(
  containerEl: HTMLElement,
  options: MountDockSearchOptions,
): DockSearchHandle {
  const disposables = new DisposableStore();
  const search = options.app?.search;
  let fallback: DockSearchViewState = {
    ...INITIAL_DOCK_SEARCH_STATE,
  };
  let destroyed = false;
  const viewsRef = options.views;

  const stateSig = signal<DockSearchViewState>(
    search ? readDockSearchState(search) : fallback,
  );
  const collapsedSig = signal<Record<string, boolean>>({});
  const copiedSig = signal(false);

  const refreshState = (): void => {
    if (destroyed) return;
    stateSig.set(search ? readDockSearchState(search) : fallback);
  };

  const patchState = (patch: Partial<DockSearchViewState>): void => {
    if (search) {
      search.setState(patch as Partial<SearchStore>);
      return;
    }
    fallback = { ...fallback, ...patch };
    refreshState();
  };

  if (search?.subscribe) {
    disposables.add(search.subscribe(refreshState));
  }

  const eventSource = options.app?.events as unknown as
    | EventSourceLike
    | undefined;
  const subscribeEvent = (
    topic: string,
    listener: (payload: unknown) => void,
  ): void => {
    if (!eventSource || typeof eventSource.on !== "function") return;
    const cleanup = asCleanup(
      eventSource.on(topic, listener as (payload: never) => void),
    );
    if (cleanup) disposables.add(cleanup);
  };
  const applyBatch = (payload: unknown): void => {
    if (!search) return;
    search.getState().applyVaultBatch(payload as SearchChangeBatch);
  };
  const applyBlindBatch = (): void => {
    applyBatch({ truncated: true, paths: [] });
  };
  subscribeEvent("vault:changed", applyBatch);
  subscribeEvent("vault:external-changed", applyBatch);
  subscribeEvent("vault:structure-changed", applyBatch);
  subscribeEvent("vault:links-changed", applyBatch);
  subscribeEvent("vault:revalidated", applyBlindBatch);
  subscribeEvent("vault:indexing-complete", applyBlindBatch);
  subscribeEvent("vault:reset", () => {
    collapsedSig.set({});
    copiedSig.set(false);
    refreshState();
  });

  const setQuery = (query: string): void => {
    if (search) search.getState().setDockSearchQuery(query);
    else patchState({ dockSearchQuery: query });
  };
  const runDockSearch = (query: string): void => {
    if (search) void search.getState().runDockSearch(query);
  };
  const clearDockSearch = (): void => {
    if (search) {
      search.getState().clearDockSearch();
      return;
    }
    patchState({
      dockSearchQuery: "",
      dockSearchResults: [],
      dockSearchTotalHits: 0,
      isDockSearchLoading: false,
      dockSearchError: null,
    });
  };
  const setSortOrder = (order: SearchSortOrder): void => {
    if (search) search.getState().setDockSortOrder(order);
    else patchState({ dockSortOrder: order });
  };
  const toggleSearchOption = (key: keyof SearchOptions): void => {
    if (search) search.getState().toggleSearchOption(key);
    else {
      const prev = fallback.searchOptions ?? {};
      patchState({ searchOptions: { ...prev, [key]: !prev[key] } });
    }
  };
  const toggleCollapseAll = (): void => {
    if (search) search.getState().toggleDockCollapseAll();
    else patchState({ dockCollapseAll: !fallback.dockCollapseAll });
  };
  const toggleShowMoreContext = (): void => {
    if (search) search.getState().toggleDockShowMoreContext();
    else patchState({ dockShowMoreContext: !fallback.dockShowMoreContext });
  };

  const sortedResults = computed<FileMatch[]>(() => {
    const state = stateSig.get();
    return sortDockResults(state.dockSearchResults, state.dockSortOrder);
  });
  const totalLineMatches = computed<number>(() =>
    countMatchRows(stateSig.get().dockSearchResults),
  );
  const isFileCollapsed = (path: string): boolean => {
    const state = stateSig.get();
    const collapsed = collapsedSig.get();
    if (state.dockCollapseAll) return collapsed[path] !== false;
    return Boolean(collapsed[path]);
  };
  const rows = computed<DockSearchRow[]>(() =>
    buildDockSearchRows(sortedResults.get(), isFileCollapsed),
  );

  const toggleFileCollapse = (path: string): void => {
    const state = stateSig.peek();
    const prev = collapsedSig.peek();
    const currently = state.dockCollapseAll
      ? prev[path] !== false
      : Boolean(prev[path]);
    collapsedSig.set({ ...prev, [path]: !currently });
  };
  const openNote = (path: string, line?: number): void => {
    if (!destroyed) options.onOpenNote(path, line);
  };

  let copyTimer: (() => void) | null = null;
  const handleCopyResults = async (): Promise<void> => {
    const results = sortedResults.peek();
    if (results.length === 0) return;
    const markdown = results
      .map((file) => `- [[${file.title}]] (${file.matches.length} matches)`)
      .join("\n");
    try {
      await navigator.clipboard?.writeText(markdown);
    } catch {
      // Clipboard access may be denied in tests or embedded contexts.
    }
    if (destroyed) return;
    copiedSig.set(true);
    copyTimer?.();
    copyTimer = disposables.setTimeout(() => {
      copiedSig.set(false);
      copyTimer = null;
    }, 2000);
  };

  const chromeState = computed<DockSearchChromeState>(() => {
    const state = stateSig.get();
    const sorted = sortedResults.get();
    return {
      query: state.dockSearchQuery,
      searchOptions: state.searchOptions,
      collapseAll: state.dockCollapseAll,
      showMoreContext: state.dockShowMoreContext,
      sortOrder: state.dockSortOrder,
      hasResults: sorted.length > 0,
      loading: state.isDockSearchLoading,
      error: state.dockSearchError,
      totalHits: state.dockSearchTotalHits,
      totalMatches: totalLineMatches.get(),
      copied: copiedSig.get(),
    };
  });

  const chrome = mountDockSearchChrome(
    containerEl,
    Boolean(options.onBookmarkSearch),
    chromeState.peek(),
    {
      onQueryChange: (value) => {
        setQuery(value);
        runDockSearch(value);
      },
      onRunSearch: (query) => runDockSearch(query),
      onClear: () => clearDockSearch(),
      onToggleOption: (key) => toggleSearchOption(key),
      onToggleCollapseAll: () => toggleCollapseAll(),
      onToggleShowMoreContext: () => toggleShowMoreContext(),
      onSetSortOrder: (order) => setSortOrder(order),
      onBookmark: () => {
        const query = stateSig.peek().dockSearchQuery.trim();
        if (query) options.onBookmarkSearch?.(query);
      },
      onCopy: () => void handleCopyResults(),
    },
  );
  disposables.add(() => chrome.destroy());
  disposables.add(effect(() => chrome.update(chromeState.get())));

  const contextAnchor = document.createElement("div");
  contextAnchor.setAttribute("aria-hidden", "true");
  contextAnchor.style.position = "fixed";
  contextAnchor.style.width = "0px";
  contextAnchor.style.height = "0px";
  contextAnchor.style.pointerEvents = "none";
  contextAnchor.tabIndex = -1;
  document.body.appendChild(contextAnchor);
  disposables.add(() => contextAnchor.remove());
  let contextTarget: DockSearchRow | null = null;
  const contextMenu: VanillaMenu = mountVanillaMenu({
    open: false,
    modal: "pointer",
    triggerEl: contextAnchor,
    side: "bottom",
    align: "start",
    sideOffset: 2,
    contentAttributes: {
      "data-slot": "context-menu-content",
      "aria-label": "Search result actions",
    },
    items: [],
    onOpenChange: (open) => contextMenu.setOpen(open),
    onAction: (value) => {
      contextMenu.setOpen(false);
      const target = contextTarget;
      if (!target) return;
      if (value === "open") openNote(target.file.path);
      else if (value === "copy-path") {
        void navigator.clipboard?.writeText(target.file.path).catch(() => {});
      } else if (value === "toggle-collapse") {
        toggleFileCollapse(target.file.path);
      }
    },
  });
  disposables.add(() => contextMenu.destroy());
  const openRowMenu = (row: DockSearchRow, x: number, y: number): void => {
    contextTarget = row;
    contextAnchor.style.left = `${x}px`;
    contextAnchor.style.top = `${y}px`;
    const collapsed = row.kind === "file-header" && row.collapsed;
    const items: VanillaMenuEntry[] = [
      { value: "open", label: "Open" },
      {
        value: "toggle-collapse",
        label: collapsed ? "Expand matches" : "Collapse matches",
      },
      { kind: "separator" },
      { value: "copy-path", label: "Copy path" },
    ];
    contextMenu.update({ items, open: true });
    contextMenu.setOpen(true);
  };

  const rowRenders = new Map<HTMLElement, DockRowRenderHandle>();
  const rowSignatures = new Map<HTMLElement, string>();
  const currentRowByEl = new WeakMap<HTMLElement, DockSearchRow>();
  const rowSignature = (row: DockSearchRow): string => {
    const state = stateSig.peek();
    if (row.kind === "file-header") {
      return `${row.key}|${state.dockSearchQuery}|${row.collapsed}|${state.dockShowMoreContext}`;
    }
    return `${row.key}|${state.dockSearchQuery}|${row.propertyOnly}|${state.dockShowMoreContext}|${row.match.text}|${row.match.highlights.length}|${row.match.contextBefore.length}|${row.match.contextAfter.length}`;
  };
  const renderRowAt = (el: HTMLElement, index: number): void => {
    const row = rows.peek()[index];
    if (!row) return;
    const signature = rowSignature(row);
    if (rowSignatures.get(el) === signature) return;
    rowRenders.get(el)?.destroy();
    currentRowByEl.set(el, row);
    rowSignatures.set(el, signature);
    const state = stateSig.peek();
    const handle = renderDockRow(el as HTMLDivElement, row, {
      query: state.dockSearchQuery,
      showMoreContext: state.dockShowMoreContext,
      views: viewsRef,
      onToggleFile: toggleFileCollapse,
      onOpen: openNote,
    });
    rowRenders.set(el, handle);
  };

  const virtualList: VirtualListHandle = bindVirtualList({
    scrollEl: chrome.scrollEl,
    innerEl: chrome.innerEl,
    count: computed(() => rows.get().length),
    estimateSize: (index) => {
      const row = rows.peek()[index];
      if (!row || row.kind === "file-header") return 30;
      const showContext = stateSig.peek().dockShowMoreContext;
      return (
        26 +
        (showContext
          ? (row.match.contextBefore.length + row.match.contextAfter.length) * 18
          : 0)
      );
    },
    overscan: 8,
    initialRect: { width: 320, height: 600 },
    getItemKey: (index) => rows.peek()[index]?.key ?? index,
    createRow: (item: VirtualItem) => {
      const el = document.createElement("div");
      el.style.position = "absolute";
      el.style.top = "0px";
      el.style.left = "0px";
      el.style.width = "100%";
      renderRowAt(el, item.index);
      return el;
    },
    updateRow: (el, item) => renderRowAt(el, item.index),
    destroyRow: (el) => {
      rowRenders.get(el)?.destroy();
      rowRenders.delete(el);
      rowSignatures.delete(el);
    },
    disposables,
  });

  let previousRows: DockSearchRow[] | null = null;
  disposables.add(
    effect(() => {
      const next = rows.get();
      if (next === previousRows) return;
      previousRows = next;
      virtualList.measure();
      virtualList.refresh();
    }),
  );

  disposables.addEventListener(chrome.scrollEl, "contextmenu", (event) => {
    const mouse = event as MouseEvent;
    const target = (mouse.target as Element | null)?.closest<HTMLElement>(
      "[data-dock-row-key]",
    );
    if (!target) return;
    const row = currentRowByEl.get(target);
    if (!row) return;
    mouse.preventDefault();
    openRowMenu(row, mouse.clientX, mouse.clientY);
  });

  const rowActionButtons = (): HTMLButtonElement[] =>
    Array.from(
      chrome.scrollEl.querySelectorAll<HTMLButtonElement>(
        "[data-dock-row-action]",
      ),
    );
  disposables.addEventListener(chrome.root, "keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    if (key !== "ArrowDown" && key !== "ArrowUp") return;
    const target = event.target as HTMLElement | null;
    const buttons = rowActionButtons();
    if (buttons.length === 0) return;
    if (target === chrome.root.querySelector("input")) {
      event.preventDefault();
      (key === "ArrowDown" ? buttons[0] : buttons[buttons.length - 1])?.focus();
      return;
    }
    const current = target?.closest<HTMLButtonElement>(
      "[data-dock-row-action]",
    );
    if (!current) return;
    const index = buttons.indexOf(current);
    if (index === -1) return;
    event.preventDefault();
    const nextIndex =
      key === "ArrowDown"
        ? Math.min(buttons.length - 1, index + 1)
        : Math.max(0, index - 1);
    buttons[nextIndex]?.focus();
  });

  return {
    element: chrome.root,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      copyTimer?.();
      copyTimer = null;
      virtualList.dispose();
      disposables.dispose();
      rowRenders.clear();
      rowSignatures.clear();
    },
  };
}

export interface CreateSearchBasaltViewOptions {
  readonly services?: ViewServices;
  readonly onBookmarkSearch?: (query: string) => void;
}

/** Native `BasaltView` for the left-dock Search section. */
export function createSearchBasaltView(
  options: CreateSearchBasaltViewOptions = {},
): BasaltView {
  let handle: DockSearchHandle | null = null;
  return {
    type: "search",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      const services = options.services;
      handle = mountDockSearch(containerEl, {
        app: ctx.app as unknown as SearchAppLike,
        onOpenNote: (path, line) => {
          void services?.openNote(
            path,
            line !== undefined ? { line } : undefined,
          );
        },
        onBookmarkSearch: options.onBookmarkSearch,
        views: services?.views,
      });
    },
    dispose(): void {
      handle?.destroy();
      handle = null;
    },
  };
}
