/**
 * Native virtualized tag tree for the Tags pane (ADR-0151).
 * Renders section shelves and tag rows over the shared `bindVirtualList`
 * (`@tanstack/virtual-core`) binding, keeping keyed row elements stable
 * across updates and handling loading/error/empty/no-match states. No React.
 */
import {
  mountVanillaButton,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  bindVirtualList,
  type VirtualListHandle,
} from "@workspace/ui/lib/dom-signals-virtual";
import { DisposableStore } from "@workspace/utils/pure";
import type { TagTreeSortOrder } from "../lib/tagTree";
import type { TagRow } from "../lib/tagRowsModel";
import type { TagRecord } from "../types";
import {
  createTagTreeRowHandle,
  type TagTreeRowCallbacks,
  type TagTreeRowHandle,
  type TagTreeRowState,
} from "./TagTreeRow";

const ROW_HEIGHT = 26;

export interface TagTreeState extends TagTreeRowState {
  readonly rows: TagRow[];
  readonly isLoading: boolean;
  readonly hasTags: boolean;
  readonly shownError: string | null;
  readonly filter: string;
  readonly records: Record<string, TagRecord>;
  readonly sortOrder: TagTreeSortOrder;
}

export type TagTreeCallbacks = TagTreeRowCallbacks & {
  onClearFilter(): void;
};

export interface TagTreeHandle {
  render(state: TagTreeState): void;
  destroy(): void;
}

export function tagRowKey(row: TagRow): string {
  if (row.kind === "section") return `section:${row.id}`;
  return `${row.pinned ? "pinned:" : ""}${row.node.full}`;
}

export function mountTagTree(
  containerEl: HTMLElement,
  callbacks: TagTreeCallbacks,
): TagTreeHandle {
  let disposed = false;
  let staticStore = new DisposableStore();
  let virtualList: VirtualListHandle | null = null;
  let scrollEl: HTMLDivElement | null = null;
  let innerEl: HTMLDivElement | null = null;
  let currentRows: TagRow[] = [];
  let currentState: TagTreeState | null = null;
  let lastRenderKey = "";
  const rowHandles = new WeakMap<HTMLElement, TagTreeRowHandle>();

  const disposeStatic = (): void => {
    staticStore.dispose();
    staticStore = new DisposableStore();
  };

  const destroyVirtual = (): void => {
    virtualList?.dispose();
    virtualList = null;
    scrollEl?.remove();
    scrollEl = null;
    innerEl = null;
  };

  const setStatic = (build: (store: DisposableStore) => HTMLElement): void => {
    destroyVirtual();
    disposeStatic();
    containerEl.replaceChildren(build(staticStore));
  };

  const renderLoading = (): void => {
    setStatic(() => {
      const wrap = document.createElement("div");
      wrap.className = "flex-1 overflow-hidden px-1 pt-1";
      const skeleton = document.createElement("output");
      skeleton.className = "flex flex-col gap-0.5 p-1.5 select-none";
      skeleton.setAttribute("aria-busy", "true");
      skeleton.setAttribute("aria-label", "Loading tags…");
      const widths = [65, 80, 50, 75, 60, 45, 70, 55];
      for (let i = 0; i < 8; i += 1) {
        const row = document.createElement("div");
        row.className = "flex h-6 items-center gap-2 rounded px-1.5";
        row.style.paddingLeft = `${(i % 3) * 16 + 6}px`;
        const glyph = document.createElement("div");
        glyph.className =
          "h-3.5 w-3.5 shrink-0 rounded bg-[var(--sat-surface-3)]/60 animate-pulse";
        const bar = document.createElement("div");
        bar.className =
          "h-3 rounded bg-[var(--sat-surface-3)]/60 animate-pulse";
        bar.style.width = `${widths[i % widths.length]}%`;
        row.append(glyph, bar);
        skeleton.appendChild(row);
      }
      wrap.appendChild(skeleton);
      return wrap;
    });
  };

  const renderError = (message: string): void => {
    setStatic(() => {
      const p = document.createElement("p");
      p.className =
        "px-3 py-3 sat-type-compact text-[var(--sat-state-danger)]";
      p.textContent = message;
      return p;
    });
  };

  const renderEmpty = (): void => {
    setStatic(() => {
      const wrap = document.createElement("div");
      wrap.className =
        "flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-8 text-center";
      const heading = document.createElement("p");
      heading.className =
        "sat-type-compact font-medium text-[var(--sat-text-primary)]";
      heading.textContent = "No tags yet";
      const detail = document.createElement("p");
      detail.className =
        "max-w-44 sat-type-label leading-relaxed text-[var(--sat-text-muted)]";
      detail.append(document.createTextNode("Tag a note with "));
      const code = document.createElement("code");
      code.className = "text-[var(--sat-text-secondary)]";
      code.textContent = "#tag";
      detail.append(code, document.createTextNode(" to start a taxonomy."));
      wrap.append(heading, detail);
      return wrap;
    });
  };

  const renderNoMatches = (filter: string): void => {
    setStatic((store) => {
      const wrap = document.createElement("div");
      wrap.className =
        "flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-8 text-center";
      const text = document.createElement("p");
      text.className = "sat-type-compact text-[var(--sat-text-muted)]";
      text.textContent = `No tags match “${filter}”.`;
      const clear = mountVanillaButton({
        type: "button",
        className:
          "inline-flex h-7 cursor-pointer items-center justify-center rounded-[min(var(--radius-md),12px)] px-2.5 sat-type-body text-[var(--sat-text-secondary)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)]",
        onClick: () => {
          if (!disposed) callbacks.onClearFilter();
        },
      });
      clear.element.textContent = "Clear filter";
      store.add(() => clear.destroy());
      wrap.append(text, clear.element);
      return wrap;
    });
  };

  const rowKeyAt = (index: number): string => {
    const row = currentRows[index];
    return row ? tagRowKey(row) : `missing:${index}`;
  };

  const ensureListHost = (): {
    scroll: HTMLDivElement;
    inner: HTMLDivElement;
  } => {
    if (!scrollEl || !innerEl) {
      disposeStatic();
      scrollEl = document.createElement("div");
      scrollEl.className = "min-h-0 flex-1 overflow-auto px-2 py-1.5";
      innerEl = document.createElement("div");
      innerEl.className = "relative w-full";
      scrollEl.appendChild(innerEl);
      containerEl.replaceChildren(scrollEl);
    }
    return { scroll: scrollEl, inner: innerEl };
  };

  const ensureVirtualList = (): VirtualListHandle => {
    if (virtualList) return virtualList;
    const { scroll, inner } = ensureListHost();
    virtualList = bindVirtualList({
      scrollEl: scroll,
      innerEl: inner,
      count: () => currentRows.length,
      estimateSize: () => ROW_HEIGHT,
      overscan: 10,
      initialRect: { width: 300, height: 600 },
      getItemKey: (index) => rowKeyAt(index),
      createRow: (item) => {
        const handle = createTagTreeRowHandle(callbacks);
        const row = currentRows[item.index];
        if (row) handle.update(row, currentState!);
        handle.element.dataset.virtualIndex = String(item.index);
        rowHandles.set(handle.element, handle);
        return handle.element;
      },
      updateRow: (el, item) => {
        const handle = rowHandles.get(el);
        const row = currentRows[item.index];
        el.dataset.virtualIndex = String(item.index);
        if (handle && row) handle.update(row, currentState!);
      },
      destroyRow: (el) => {
        rowHandles.get(el)?.destroy();
        rowHandles.delete(el);
      },
    });
    return virtualList;
  };

  const treeRenderKey = (state: TagTreeState): string => {
    if (state.isLoading) return "loading";
    if (state.shownError) return `error:${state.shownError}`;
    if (!state.hasTags) return "empty";
    if (state.rows.length === 0) return `no-match:${state.filter}`;
    const parts: string[] = [`sort:${state.sortOrder}`];
    if (state.renamingTag) parts.push(`rename:${state.renamingTag}`);
    for (const row of state.rows) {
      if (row.kind === "section") {
        parts.push(
          `s:${row.id}:${row.label}:${row.foldable ? 1 : 0}:${row.collapsed ? 1 : 0}`,
        );
        continue;
      }
      const color = state.records[row.node.full]?.color ?? "";
      parts.push(
        `t:${row.pinned ? 1 : 0}:${row.node.full}:${row.node.leaf}:${row.depth}:${row.collapsible ? 1 : 0}:${row.collapsed ? 1 : 0}:${row.node.count}:${row.node.entry ? 1 : 0}:${row.includeDescendants ? 1 : 0}:${color}`,
      );
    }
    return parts.join("|");
  };

  const renderList = (state: TagTreeState): void => {
    const { scroll, inner } = ensureListHost();
    currentRows = state.rows;
    currentState = state;
    const handle = ensureVirtualList();
    const virtualizer = handle.virtualizer;
    virtualizer.setOptions({
      ...virtualizer.options,
      count: currentRows.length,
      getItemKey: (index) => rowKeyAt(index),
    });
    virtualizer._willUpdate();
    handle.measure();
    const ordered = Array.from(inner.children).sort(
      (a, b) =>
        Number((a as HTMLElement).dataset.virtualIndex ?? 0) -
        Number((b as HTMLElement).dataset.virtualIndex ?? 0),
    );
    for (const child of ordered) inner.appendChild(child);
    if (state.renamingTag) {
      const renameInput = scroll.querySelector<HTMLInputElement>(
        'input[aria-label="Rename tag"]',
      );
      if (renameInput && document.activeElement !== renameInput) {
        renameInput.focus();
      }
    }
  };

  return {
    render(state) {
      if (disposed) return;
      const key = treeRenderKey(state);
      if (key === lastRenderKey && containerEl.firstChild) return;
      lastRenderKey = key;
      if (state.isLoading) renderLoading();
      else if (state.shownError) renderError(state.shownError);
      else if (!state.hasTags) renderEmpty();
      else if (state.rows.length === 0) renderNoMatches(state.filter);
      else renderList(state);
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      destroyVirtual();
      disposeStatic();
      lastRenderKey = "";
      containerEl.replaceChildren();
    },
  };
}
