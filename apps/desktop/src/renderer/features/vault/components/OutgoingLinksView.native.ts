/**
 * Native imperative Outgoing Links dock view (ADR-0149 / ADR-0151).
 * Pure vanilla DOM over the vanilla primitives, virtualized list binding,
 * and native row builders. No React, no hooks, no title tooltips.
 */
import { createIconSvg } from "@workspace/icons";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import {
  bindVirtualList,
  type VirtualListHandle,
} from "@workspace/ui/lib/dom-signals-virtual";
import { DisposableStore, signal } from "@workspace/utils/pure";
import type { OutgoingLinkEntry, OutgoingUnlinkedMatch } from "../types";
import { buildOutgoingRows, type OutgoingRow } from "../lib/outgoingRows";
import {
  createOutgoingRowElement,
  type OutgoingRowHandle,
} from "./OutgoingLinksRows.native";
import { mountOutgoingChrome } from "./OutgoingLinksViewChrome";

const ROW_HEIGHT = 26;
const MATCH_ROW_HEIGHT = 52;

function rowHeight(row: OutgoingRow | undefined): number {
  return row?.kind === "match" ? MATCH_ROW_HEIGHT : ROW_HEIGHT;
}

function outgoingRowKey(row: OutgoingRow | undefined, index: number): string {
  if (!row) return `missing:${index}`;
  switch (row.kind) {
    case "section":
      return `section:${row.id}`;
    case "link":
      return `link:${row.entry.resolvedPath ?? row.entry.rawTarget}:${row.entry.subpath}`;
    case "empty":
      return `empty:${row.id}`;
    case "match":
      return `match:${row.match.line}:${row.match.startColumn}`;
  }
}

export interface OutgoingLinksViewProps {
  /** Unique outgoing links of the active note, in first-occurrence order. */
  links: OutgoingLinkEntry[];
  loading?: boolean;
  loadError?: boolean;
  unlinkedMentions: OutgoingUnlinkedMatch[];
  unlinkedExpanded?: boolean;
  onToggleUnlinked?: () => void;
  onOpenLink: (entry: OutgoingLinkEntry) => void | Promise<boolean>;
  onOpenMatch: (match: OutgoingUnlinkedMatch) => void;
  onLinkMatch: (match: OutgoingUnlinkedMatch, file: string) => Promise<boolean>;
  /** The note currently shown; a change clears a stale link error. */
  targetPath?: string | null;
}

export interface OutgoingLinksViewHandle {
  readonly element: HTMLElement;
  update(next: OutgoingLinksViewProps): void;
  destroy(): void;
}

export function mountOutgoingLinksView(
  containerEl: HTMLElement,
  initialProps: OutgoingLinksViewProps,
): OutgoingLinksViewHandle {
  const disposables = new DisposableStore();
  let props: OutgoingLinksViewProps = { ...initialProps };
  let disposed = false;

  let filter = "";
  let searchOpen = false;
  let linksCollapsed = false;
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
  let currentRows: OutgoingRow[] = [];
  let currentViewState = { linkingKeys: new Set<string>() };
  const rowCount = signal(0);
  const rowHandles = new WeakMap<HTMLElement, OutgoingRowHandle>();

  const chrome = mountOutgoingChrome(
    root,
    bodyHost,
    {
      linksCount: props.links.length,
      searchOpen,
      filtering: false,
      filter,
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
      onToggleAll: () => {
        const unlinkedOpen = props.onToggleUnlinked
          ? Boolean(props.unlinkedExpanded)
          : fallbackUnlinkedExpanded;
        const allCollapsed = linksCollapsed && !unlinkedOpen;
        if (allCollapsed) {
          linksCollapsed = false;
          if (!unlinkedOpen) toggleUnlinked();
        } else {
          linksCollapsed = true;
          if (unlinkedOpen) toggleUnlinked();
        }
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
      scroll.setAttribute("data-testid", "outgoing-links-list");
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

  const renderStatic = (build: (store: DisposableStore) => HTMLElement): void => {
    destroyList();
    disposeStatic();
    bodyHost.replaceChildren(build(staticStore));
  };

  const toggleUnlinked = (): void => {
    if (props.onToggleUnlinked) props.onToggleUnlinked();
    else fallbackUnlinkedExpanded = !fallbackUnlinkedExpanded;
  };

  const handleLinkMatch = async (
    match: OutgoingUnlinkedMatch,
    file: string,
  ): Promise<void> => {
    const key = `${file}:${match.line}:${match.startColumn}`;
    linkError = null;
    linkingKeys.add(key);
    render();
    try {
      if (!(await props.onLinkMatch(match, file))) {
        linkError = "Mention changed or editor unavailable. Reopen and retry.";
      }
    } catch (error) {
      linkError = String(error);
    } finally {
      linkingKeys.delete(key);
      render();
    }
  };

  const handleOpenLink = async (entry: OutgoingLinkEntry): Promise<boolean> => {
    try {
      const opened = await props.onOpenLink(entry);
      if (opened === false) {
        linkError = `Couldn't create "${entry.rawTarget}" — the name may not be a valid path.`;
        render();
        return false;
      }
      return true;
    } catch {
      linkError = `Couldn't create "${entry.rawTarget}" — the name may not be a valid path.`;
      render();
      return false;
    }
  };

  const callbacks = {
    onToggleSection: (sectionId: string) => {
      if (disposed) return;
      if (sectionId === "links") linksCollapsed = !linksCollapsed;
      else toggleUnlinked();
      render();
    },
    onOpenLink: (entry: OutgoingLinkEntry) => {
      void handleOpenLink(entry);
    },
    onOpenMatch: (match: OutgoingUnlinkedMatch) => {
      props.onOpenMatch(match);
    },
    onLinkMatch: (match: OutgoingUnlinkedMatch, file: string) => {
      void handleLinkMatch(match, file);
    },
  };

  const render = (): void => {
    if (disposed) return;
    const links = props.links;
    const unlinkedMentions = props.unlinkedMentions;
    const unlinkedOpen = props.onToggleUnlinked
      ? Boolean(props.unlinkedExpanded)
      : fallbackUnlinkedExpanded;
    const rows = buildOutgoingRows({
      links,
      unlinked: unlinkedMentions,
      filter,
      linksCollapsed,
      unlinkedCollapsed: !unlinkedOpen,
    });
    const hasAnyItems = links.length > 0 || unlinkedMentions.length > 0;
    const filtering = filter.trim().length > 0;
    const allCollapsed = linksCollapsed && !unlinkedOpen;

    chrome.sync({
      linksCount: links.length,
      searchOpen,
      filtering,
      filter,
      allCollapsed,
      linkError,
    });

    if (props.loading) {
      renderStatic(() => {
        const p = document.createElement("p");
        p.className =
          "px-4 py-3 sat-type-compact text-[var(--sat-text-muted)]";
        p.textContent = "Loading outgoing links…";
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
        p.textContent = "Could not load outgoing links.";
        return p;
      });
      return;
    }
    if (!hasAnyItems) {
      renderStatic(() => {
        const empty = document.createElement("div");
        empty.className =
          "flex flex-1 flex-col items-center justify-center gap-1.5 px-6 pb-8 text-center text-[var(--sat-text-muted)]";
        const icon = createIconSvg("link", {
          size: 28,
          className: "mb-1 opacity-40",
        });
        if (icon) empty.appendChild(icon);
        const heading = document.createElement("p");
        heading.className =
          "sat-type-compact font-medium text-[var(--sat-text-primary)]";
        heading.textContent = "No outgoing links";
        const detail = document.createElement("p");
        detail.className = "max-w-48 sat-type-label leading-relaxed";
        detail.textContent = "Links you add to this note will appear here.";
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

    currentRows = rows;
    currentViewState = { linkingKeys: new Set(linkingKeys) };
    const { scroll, inner } = ensureList();
    if (!virtualList) {
      rowCount.set(rows.length);
      virtualList = bindVirtualList({
        scrollEl: scroll,
        innerEl: inner,
        count: rowCount,
        estimateSize: (index) => rowHeight(currentRows[index]),
        overscan: 12,
        initialRect: { width: 300, height: 600 },
        getItemKey: (index) => outgoingRowKey(currentRows[index], index),
        createRow: (item) => {
          const row = currentRows[item.index];
          const handle = createOutgoingRowElement(callbacks);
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
      virtualList.measure();
    }
  };

  render();

  return {
    element: root,
    update(next) {
      if (disposed) return;
      const previousTarget = props.targetPath ?? null;
      props = { ...next };
      if ((props.targetPath ?? null) !== previousTarget) {
        linkError = null;
      }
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
