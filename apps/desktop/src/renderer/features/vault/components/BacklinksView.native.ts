/**
 * Native imperative Backlinks dock view (ADR-0149 / ADR-0151).
 * Pure vanilla DOM over the vanilla primitives, virtualized list binding,
 * and native row builders. No React, no hooks, no title tooltips.
 */
import { dirname } from "@workspace/ui";
import { createIconSvg } from "@workspace/icons";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import {
  bindVirtualList,
  type VirtualListHandle,
} from "@workspace/ui/lib/dom-signals-virtual";
import { DisposableStore, signal } from "@workspace/utils/pure";
import type { BacklinkEntry, BacklinkMention } from "../types";
import {
  buildBacklinksRows,
  type BacklinkSort,
  type BacklinksRow,
} from "../lib/backlinkRows";
import {
  createBacklinksRowElement,
  type BacklinkRowHandle,
} from "./BacklinksRows.native";
import { mountBacklinksChrome } from "./BacklinksViewChrome";

export interface BacklinksViewProps {
  /** Notes that link to the active note, each with its mention lines. */
  backlinks: BacklinkEntry[];
  loading?: boolean;
  loadError?: boolean;
  unlinkedMentions: BacklinkEntry[];
  unlinkedExpanded?: boolean;
  onToggleUnlinked?: () => void;
  onOpenNote: (path: string, line?: number) => void;
  onLinkMention: (path: string, mention: BacklinkMention) => Promise<boolean>;
}

export interface BacklinksViewHandle {
  readonly element: HTMLElement;
  update(next: BacklinksViewProps): void;
  destroy(): void;
}

function backlinksRowKey(row: BacklinksRow): string {
  switch (row.kind) {
    case "section":
      return `section:${row.id}`;
    case "folder":
      return `folder:${row.folder}`;
    case "note":
      return `note:${row.entry.path}`;
    case "mention":
      return `mention:${row.entry.path}:${row.mention.line}`;
    case "more-mentions":
      return `more:${row.entry.path}`;
    case "hint":
      return `hint:${row.entry.path}`;
    case "empty":
      return "empty:linked";
    case "unlinked":
      return `unlinked:${row.entry.path}:${row.mention.line}`;
  }
}

export function mountBacklinksView(
  containerEl: HTMLElement,
  initialProps: BacklinksViewProps,
): BacklinksViewHandle {
  const disposables = new DisposableStore();
  let props: BacklinksViewProps = { ...initialProps };
  let disposed = false;

  let filter = "";
  let searchOpen = false;
  let sort: BacklinkSort = "name";
  let linkedCollapsed = false;
  const collapsedFolders = new Set<string>();
  const expandedNotes = new Set<string>();
  const showAllMentions = new Set<string>();
  let fallbackUnlinkedExpanded = initialProps.unlinkedExpanded ?? false;
  const linkingKeys = new Set<string>();
  let linkError: string | null = null;

  const root = document.createElement("div");
  root.className =
    "flex h-full flex-col overflow-hidden bg-[var(--sat-surface-2)]";

  const bodyHost = document.createElement("div");
  bodyHost.className = "flex min-h-0 flex-1 flex-col";
  root.appendChild(bodyHost);

  let staticStore = new DisposableStore();
  let listScroll: HTMLDivElement | null = null;
  let listInner: HTMLDivElement | null = null;
  let virtualList: VirtualListHandle | null = null;
  let currentRows: BacklinksRow[] = [];
  let currentViewState = { linkingKeys: new Set<string>() };
  const rowCount = signal(0);
  const rowHandles = new WeakMap<HTMLElement, BacklinkRowHandle>();

  const chrome = mountBacklinksChrome(
    root,
    bodyHost,
    {
      totalCount: props.backlinks.length,
      hasAnyMentions:
        props.backlinks.length > 0 || props.unlinkedMentions.length > 0,
      searchOpen,
      filtering: false,
      filter,
      sort,
      allCollapsed: false,
      linkError,
    },
    {
      onToggleFilter: () => {
        searchOpen = !searchOpen;
        if (!searchOpen) filter = "";
        render();
      },
      onFilterChange: (value) => {
        if (value === filter) return;
        filter = value;
        render();
      },
      onFilterEscape: () => {
        searchOpen = false;
        filter = "";
        render();
      },
      onFilterClear: () => {
        if (filter === "") return;
        filter = "";
        render();
      },
      onSortChange: (nextSort) => {
        sort = nextSort;
        render();
      },
      onCollapseAll: () => {
        const allFolders = [
          ...new Set(props.backlinks.map((entry) => dirname(entry.path))),
        ];
        const allCollapsed =
          allFolders.length > 0 &&
          expandedNotes.size === 0 &&
          allFolders.every((folder) => collapsedFolders.has(folder));
        collapsedFolders.clear();
        if (!allCollapsed) {
          for (const folder of allFolders) collapsedFolders.add(folder);
        }
        expandedNotes.clear();
        showAllMentions.clear();
        render();
      },
    },
  );

  containerEl.appendChild(root);

  const destroyVirtualList = (): void => {
    virtualList?.dispose();
    virtualList = null;
  };

  const destroyList = (): void => {
    destroyVirtualList();
    listScroll?.remove();
    listScroll = null;
    listInner = null;
  };

  const disposeStatic = (): void => {
    staticStore.dispose();
    staticStore = new DisposableStore();
  };

  const ensureList = (): { scroll: HTMLDivElement; inner: HTMLDivElement } => {
    if (!listScroll || !listInner) {
      destroyList();
      const scroll = document.createElement("div");
      scroll.className = "min-h-0 flex-1 overflow-auto px-1 pb-2";
      scroll.setAttribute("data-testid", "backlinks-list");
      const inner = document.createElement("div");
      inner.className = "relative w-full";
      scroll.appendChild(inner);
      listScroll = scroll;
      listInner = inner;
    }
    if (listScroll.parentElement !== bodyHost) {
      bodyHost.replaceChildren(listScroll);
    }
    return { scroll: listScroll, inner: listInner! };
  };

  const syncVirtualList = (rows: BacklinksRow[]): void => {
    currentRows = rows;
    currentViewState = { linkingKeys: new Set(linkingKeys) };
    const { scroll, inner } = ensureList();
    if (!virtualList) {
      rowCount.set(rows.length);
      virtualList = bindVirtualList({
        scrollEl: scroll,
        innerEl: inner,
        count: rowCount,
        estimateSize: () => 26,
        overscan: 12,
        initialRect: { width: 300, height: 600 },
        getItemKey: (index) => {
          const row = currentRows[index];
          return row ? backlinksRowKey(row) : `missing:${index}`;
        },
        createRow: (item) => {
          const row = currentRows[item.index];
          const handle = createBacklinksRowElement(callbacks);
          rowHandles.set(handle.element, handle);
          if (row) handle.update(row, currentViewState);
          return handle.element;
        },
        updateRow: (el, item) => {
          const row = currentRows[item.index];
          const handle = rowHandles.get(el);
          if (row && handle) handle.update(row, currentViewState);
        },
        destroyRow: (el) => {
          const handle = rowHandles.get(el);
          handle?.destroy();
          rowHandles.delete(el);
        },
      });
      return;
    }
    if (rowCount.get() !== rows.length) {
      rowCount.set(rows.length);
    } else {
      virtualList.refresh();
    }
  };

  const renderStatic = (build: (store: DisposableStore) => HTMLElement): void => {
    destroyList();
    disposeStatic();
    bodyHost.replaceChildren(build(staticStore));
  };

  const handleLinkMention = async (
    entry: BacklinkEntry,
    mention: BacklinkMention,
  ): Promise<void> => {
    const key = `${entry.path}:${mention.line}`;
    linkError = null;
    linkingKeys.add(key);
    render();
    try {
      if (!(await props.onLinkMention(entry.path, mention))) {
        linkError = "Mention changed or editor unavailable. Reopen and retry.";
      }
    } catch (error) {
      linkError = String(error);
    } finally {
      linkingKeys.delete(key);
      render();
    }
  };

  const callbacks = {
    onOpenNote: (path: string, line?: number) => {
      if (line === undefined) props.onOpenNote(path);
      else props.onOpenNote(path, line);
    },
    onToggleSection: (sectionId: string) => {
      if (disposed) return;
      if (sectionId === "linked") {
        linkedCollapsed = !linkedCollapsed;
      } else if (props.onToggleUnlinked) {
        props.onToggleUnlinked();
      } else {
        fallbackUnlinkedExpanded = !fallbackUnlinkedExpanded;
      }
      render();
    },
    onToggleFolder: (folder: string) => {
      if (disposed) return;
      if (collapsedFolders.has(folder)) collapsedFolders.delete(folder);
      else collapsedFolders.add(folder);
      render();
    },
    onToggleNote: (path: string) => {
      if (disposed) return;
      if (expandedNotes.has(path)) expandedNotes.delete(path);
      else expandedNotes.add(path);
      render();
    },
    onShowAllMentions: (path: string) => {
      if (disposed) return;
      showAllMentions.add(path);
      render();
    },
    onLinkMention: (entry: BacklinkEntry, mention: BacklinkMention) => {
      void handleLinkMention(entry, mention);
    },
  };

  const render = (): void => {
    if (disposed) return;
    const backlinks = props.backlinks;
    const unlinkedMentions = props.unlinkedMentions;
    const hasAnyMentions = backlinks.length > 0 || unlinkedMentions.length > 0;
    const unlinkedOpen = props.onToggleUnlinked
      ? Boolean(props.unlinkedExpanded)
      : fallbackUnlinkedExpanded;
    const rows = buildBacklinksRows({
      backlinks,
      unlinkedMentions,
      filter,
      linkedCollapsed,
      unlinkedCollapsed: !unlinkedOpen,
      sort,
      collapsedFolders,
      expandedNotes,
      showAllMentions,
    });
    const filtering = filter.trim().length > 0;
    const linkedSection = rows.find(
      (row) => row.kind === "section" && row.id === "linked",
    );
    const totalCount =
      linkedSection?.kind === "section"
        ? (linkedSection.count ?? 0)
        : filtering
          ? 0
          : backlinks.length;
    const allFolders = [
      ...new Set(backlinks.map((entry) => dirname(entry.path))),
    ];
    const allCollapsed =
      allFolders.length > 0 &&
      expandedNotes.size === 0 &&
      allFolders.every((folder) => collapsedFolders.has(folder));

    chrome.sync({
      totalCount,
      hasAnyMentions,
      searchOpen,
      filtering,
      filter,
      sort,
      allCollapsed,
      linkError,
    });

    if (props.loading) {
      renderStatic(() => {
        const p = document.createElement("p");
        p.className =
          "px-4 py-3 sat-type-compact text-[var(--sat-text-muted)]";
        p.textContent = "Loading backlinks…";
        return p;
      });
      return;
    }
    if (props.loadError) {
      renderStatic(() => {
        const p = document.createElement("p");
        p.setAttribute("role", "alert");
        p.className =
          "px-4 py-3 sat-type-compact text-[var(--sat-state-danger)]";
        p.textContent = "Could not load backlinks.";
        return p;
      });
      return;
    }
    if (!hasAnyMentions) {
      renderStatic(() => {
        const empty = document.createElement("div");
        empty.className =
          "flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 pb-8 text-center sat-type-compact text-[var(--sat-text-muted)]";
        const icon = createIconSvg("link", {
          size: 28,
          className: "mb-1 opacity-40 text-[var(--sat-text-muted)]",
        });
        if (icon) empty.appendChild(icon);
        const heading = document.createElement("p");
        heading.className = "font-medium text-[var(--sat-text-primary)]";
        heading.textContent = "No backlinks";
        const detail = document.createElement("p");
        detail.className = "max-w-44 sat-type-label leading-relaxed";
        detail.textContent = "Notes that link to this one will appear here.";
        empty.append(heading, detail);
        return empty;
      });
      return;
    }
    if (rows.length === 0) {
      renderStatic((store) => {
        const wrap = document.createElement("div");
        wrap.className =
          "flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-8 text-center";
        const text = document.createElement("p");
        text.className = "sat-type-compact text-[var(--sat-text-muted)]";
        text.textContent = `No matches for “${filter}”.`;
        const clear = mountVanillaButton({
          type: "button",
          className:
            "inline-flex h-6 items-center justify-center rounded-[var(--sat-radius-md)] px-2 sat-type-label text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] cursor-pointer",
          onClick: () => {
            if (disposed) return;
            filter = "";
            render();
          },
        });
        clear.element.textContent = "Clear filter";
        store.add(() => clear.destroy());
        wrap.append(text, clear.element);
        return wrap;
      });
      return;
    }

    syncVirtualList(rows);
  };

  render();

  return {
    element: root,
    update(next) {
      if (disposed) return;
      props = { ...next };
      render();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      destroyList();
      disposeStatic();
      chrome.destroy();
      disposables.dispose();
      root.remove();
    },
  };
}
