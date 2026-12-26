import { createIconSvg } from "@workspace/icons";
import { createHighlightedTextElement } from "@workspace/ui/components/prompt";
import { bindVirtualList } from "@workspace/ui/lib/dom-signals-virtual";
import { cn } from "@workspace/ui/lib/utils";
import { signal } from "@workspace/utils/pure";

import { cleanMarkdownSnippet, windowSnippet } from "../lib/searchText";
import type { MatchRow as MatchRowData } from "../lib/resultRows";
import type { FileMatch, Highlight } from "../types";

export type SearchListRow =
  | { kind: "file"; key: string; file: FileMatch }
  | { kind: "match"; key: string; row: MatchRowData };

export interface SearchListState {
  rows: readonly SearchListRow[];
  selectedIndex: number;
  selectedRowIndex: number;
  query: string;
  emptyText: string | null;
}

export interface SearchListHandle {
  readonly element: HTMLDivElement;
  update(state: SearchListState): void;
  destroy(): void;
}

export interface SearchListOptions {
  onOpen: (path: string, line: number) => void;
  onKeyDown: (event: KeyboardEvent) => void;
}

const EMPTY_STATE: SearchListState = Object.freeze({
  rows: [],
  selectedIndex: 0,
  selectedRowIndex: -1,
  query: "",
  emptyText: "Search your vault",
});

function appendHighlightedSnippet(
  host: HTMLElement,
  text: string,
  highlights: Highlight[],
  markClassName: string,
): void {
  const windowed = windowSnippet(text, highlights);
  let cursor = 0;
  for (const h of windowed.highlights) {
    const start = Math.max(cursor, Math.min(h.start, windowed.text.length));
    const end = Math.max(start, Math.min(h.end, windowed.text.length));
    if (start > cursor) {
      host.appendChild(document.createTextNode(windowed.text.slice(cursor, start)));
    }
    if (end > start) {
      const mark = document.createElement("span");
      mark.className = markClassName;
      mark.textContent = windowed.text.slice(start, end);
      host.appendChild(mark);
    }
    cursor = end;
  }
  if (cursor < windowed.text.length) {
    host.appendChild(document.createTextNode(windowed.text.slice(cursor)));
  }
}

export function mountSearchList(
  options: SearchListOptions,
): SearchListHandle {
  const element = document.createElement("div");
  element.id = "search-result-list";
  element.tabIndex = 0;
  element.setAttribute("role", "listbox");
  element.setAttribute("aria-label", "Search results");
  element.className =
    "overflow-y-auto min-h-0 border-r border-[var(--sat-layout-divider)] basalt-slim-scroll focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]";
  element.addEventListener("keydown", options.onKeyDown);

  const innerEl = document.createElement("div");
  innerEl.style.position = "relative";
  innerEl.style.width = "100%";
  element.appendChild(innerEl);

  const emptyEl = document.createElement("div");
  emptyEl.className =
    "h-full flex flex-col items-center justify-center gap-2 px-6 text-center text-[var(--sat-text-muted)]";
  const emptyIconWrap = document.createElement("div");
  emptyIconWrap.className = "opacity-60";
  const emptyIcon = createIconSvg("file-search", {
    size: 32,
    className: "size-8",
  });
  if (emptyIcon) emptyIconWrap.appendChild(emptyIcon);
  const emptyTextEl = document.createElement("p");
  emptyTextEl.className = "sat-type-body";
  emptyEl.append(emptyIconWrap, emptyTextEl);
  emptyEl.hidden = true;
  element.appendChild(emptyEl);

  let state = EMPTY_STATE;
  const countSig = signal(0);
  const currentRowByEl = new WeakMap<HTMLElement, SearchListRow>();
  const signatureByEl = new WeakMap<HTMLElement, string>();

  const markClass = (selected: boolean): string =>
    cn(
      "rounded-[3px] px-0.5 font-semibold text-[var(--sat-text-primary)]",
      selected
        ? "bg-[var(--sat-find-match-active)]"
        : "bg-[var(--sat-find-match)]",
    );

  const renderFileRow = (
    el: HTMLElement,
    item: Extract<SearchListRow, { kind: "file" }>,
    index: number,
  ): void => {
    el.setAttribute("role", "presentation");
    el.removeAttribute("id");
    el.setAttribute("data-index", String(index));
    el.className = cn(
      "flex items-center gap-2 px-4 pb-1",
      index === 0 ? "pt-2.5" : "pt-4",
    );
    const title = document.createElement("span");
    title.className =
      "min-w-0 flex-1 truncate sat-type-label font-semibold text-[var(--sat-text-primary)]";
    title.textContent = item.file.title;
    const count = document.createElement("span");
    count.className =
      "shrink-0 font-mono sat-type-micro tabular-nums text-[var(--sat-text-muted)]";
    count.textContent = String(item.file.matches.length);
    el.replaceChildren(title, count);
  };

  const renderMatchRow = (
    el: HTMLElement,
    item: Extract<SearchListRow, { kind: "match" }>,
    index: number,
    selected: boolean,
    query: string,
  ): void => {
    const { file, match } = item.row;
    el.setAttribute("role", "option");
    el.id = `search-result-${item.row.gi}`;
    el.setAttribute("aria-selected", String(selected));
    el.tabIndex = -1;
    el.setAttribute("data-index", String(index));
    el.className = "group w-full cursor-pointer px-2 text-left";

    const inner = document.createElement("div");
    inner.className = cn(
      "flex w-full items-center gap-3 rounded-md py-1.5 pl-4 pr-3 transition-colors duration-100",
      selected
        ? "bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)]"
        : "group-hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_4%,transparent)]",
    );

    const lineEl = document.createElement("span");
    lineEl.className = cn(
      "flex w-8 shrink-0 items-center justify-end font-mono sat-type-micro tabular-nums text-[var(--sat-text-muted)] transition-opacity duration-100",
      selected ? "opacity-90" : "opacity-55",
    );
    const isTitleHit = match.anchor?.kind === "title";
    const propertyOnly =
      !isTitleHit &&
      (match.anchor?.kind === "property" || match.lineNumber === 0);
    if (isTitleHit) {
      const badge = document.createElement("span");
      badge.className =
        "rounded-[3px] bg-[var(--sat-surface-3)] px-1 text-[var(--sat-text-secondary)]";
      badge.textContent = "T";
      lineEl.appendChild(badge);
    } else if (propertyOnly) {
      const icon = createIconSvg("tag", { size: 12, className: "size-3" });
      if (icon) lineEl.appendChild(icon);
    } else {
      lineEl.textContent = String(match.lineNumber);
    }

    const contentEl = document.createElement("span");
    contentEl.className = cn(
      "min-w-0 flex-1 truncate sat-type-compact leading-relaxed",
      selected
        ? "text-[var(--sat-text-secondary)]"
        : "text-[var(--sat-text-muted)]",
    );
    if (propertyOnly) {
      contentEl.textContent = "Matched by tag or property";
    } else if (match.highlights.length > 0) {
      appendHighlightedSnippet(
        contentEl,
        match.text,
        match.highlights,
        markClass(selected),
      );
    } else {
      const cleaned = cleanMarkdownSnippet(match.text);
      contentEl.appendChild(
        createHighlightedTextElement({
          text: cleaned || match.text,
          query,
          markClassName: markClass(selected),
        }),
      );
    }

    inner.append(lineEl, contentEl);
    el.replaceChildren(inner);
    void file;
  };

  const renderRow = (el: HTMLElement, index: number): void => {
    const item = state.rows[index];
    if (!item) return;
    currentRowByEl.set(el, item);
    let signature: string;
    if (item.kind === "file") {
      signature = `file:${item.key}:${item.file.title}:${item.file.matches.length}`;
    } else {
      const { file, match, gi } = item.row;
      signature = [
        "match",
        item.key,
        gi,
        index,
        state.selectedIndex,
        state.query,
        file.path,
        file.title,
        match.lineNumber,
        match.text,
        match.anchor?.kind ?? "",
        match.highlights.map((h) => `${h.start}-${h.end}`).join(","),
      ].join("\u0000");
    }
    if (signatureByEl.get(el) === signature) return;
    signatureByEl.set(el, signature);
    if (item.kind === "file") renderFileRow(el, item, index);
    else
      renderMatchRow(
        el,
        item,
        index,
        item.row.gi === state.selectedIndex,
        state.query,
      );
  };

  const openRowAt = (el: HTMLElement): void => {
    const row = currentRowByEl.get(el);
    if (!row || row.kind !== "match") return;
    options.onOpen(row.row.file.path, row.row.match.lineNumber);
  };

  const createRow = (): HTMLElement => {
    const el = document.createElement("div");
    el.style.position = "absolute";
    el.style.top = "0px";
    el.style.left = "0px";
    el.style.width = "100%";
    el.addEventListener("click", () => openRowAt(el));
    el.addEventListener("keydown", (event) => {
      const eventKeyboard = event as KeyboardEvent;
      if (eventKeyboard.key !== "Enter" && eventKeyboard.key !== " ") return;
      if (!currentRowByEl.get(el) || currentRowByEl.get(el)!.kind !== "match")
        return;
      eventKeyboard.preventDefault();
      openRowAt(el);
    });
    return el;
  };

  const virtualList = bindVirtualList({
    scrollEl: element,
    innerEl,
    count: countSig,
    estimateSize: (index) => {
      const item = state.rows[index];
      if (!item) return 34;
      if (item.kind === "file") return index === 0 ? 32 : 36;
      return 34;
    },
    overscan: 10,
    initialRect: { width: 440, height: 560 },
    getItemKey: (index) => state.rows[index]?.key ?? index,
    createRow: () => createRow(),
    updateRow: (el, item) => renderRow(el, item.index),
    destroyRow: (el) => {
      signatureByEl.delete(el);
      currentRowByEl.delete(el);
    },
  });

  let lastScrollIndex = -1;
  let destroyed = false;

  const update = (next: SearchListState): void => {
    if (destroyed) return;
    state = next;
    countSig.set(next.rows.length);
    const hasRows = next.rows.length > 0;
    innerEl.hidden = !hasRows;
    emptyEl.hidden = hasRows;
    if (!hasRows) {
      emptyTextEl.textContent = next.emptyText ?? "";
    }
    virtualList.measure();
    virtualList.refresh();
    if (
      next.selectedRowIndex >= 0 &&
      next.selectedRowIndex < next.rows.length &&
      next.selectedRowIndex !== lastScrollIndex
    ) {
      lastScrollIndex = next.selectedRowIndex;
      virtualList.scrollToIndex(next.selectedRowIndex, { align: "auto" });
    }
  };

  update(EMPTY_STATE);

  return {
    element,
    update,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      virtualList.dispose();
      element.remove();
    },
  };
}
