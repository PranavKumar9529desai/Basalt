import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaMenu,
  mountVanillaToggle,
  mountVanillaTooltip,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaMenu,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";

import type { SearchOptions, SearchSortOrder } from "../types";

const TOOLBAR_BUTTON_CLASS =
  "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)] disabled:cursor-not-allowed disabled:opacity-30";
const OPTION_TOGGLE_CLASS =
  "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] border-0 bg-transparent sat-type-label font-semibold text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)] data-[pressed]:bg-[var(--sat-surface-2)] data-[pressed]:text-[var(--sat-accent-primary)]";

const SORT_ITEMS: readonly { value: SearchSortOrder; label: string }[] = [
  { value: "relevance", label: "Relevance" },
  { value: "name-asc", label: "File name (A to Z)" },
  { value: "name-desc", label: "File name (Z to A)" },
  { value: "matches-desc", label: "Most matches" },
  { value: "matches-asc", label: "Least matches" },
];

const SEARCH_OPTION_TOGGLES: readonly {
  option: keyof SearchOptions;
  label: string;
  tip: string;
  glyph: string;
}[] = [
  { option: "caseSensitive", label: "Match case", tip: "Match case (Aa)", glyph: "Aa" },
  { option: "wholeWord", label: "Match whole word", tip: "Match whole word", glyph: "W" },
  { option: "regex", label: "Use regular expression", tip: "Use regular expression (.*)", glyph: ".*" },
];

function buildSortItems(current: SearchSortOrder): VanillaMenuEntry[] {
  return SORT_ITEMS.map((item) => ({
    value: item.value,
    label: item.label,
    trailingIcon:
      current === item.value
        ? createIconSvg("check", {
            size: 13,
            className: "shrink-0 text-[var(--sat-accent-primary)]",
          })
        : null,
  }));
}

export interface DockSearchChromeCallbacks {
  onQueryChange(value: string): void;
  onRunSearch(query: string): void;
  onClear(): void;
  onToggleOption(key: keyof SearchOptions): void;
  onToggleCollapseAll(): void;
  onToggleShowMoreContext(): void;
  onSetSortOrder(order: SearchSortOrder): void;
  onBookmark(): void;
  onCopy(): void;
}

export interface DockSearchChromeState {
  query: string;
  searchOptions: SearchOptions;
  collapseAll: boolean;
  showMoreContext: boolean;
  sortOrder: SearchSortOrder;
  hasResults: boolean;
  loading: boolean;
  error: string | null;
  totalHits: number;
  totalMatches: number;
  copied: boolean;
}

export interface DockSearchChromeHandle {
  readonly root: HTMLDivElement;
  readonly scrollEl: HTMLDivElement;
  readonly innerEl: HTMLDivElement;
  update(state: DockSearchChromeState): void;
  destroy(): void;
}

export function mountDockSearchChrome(
  containerEl: HTMLElement,
  hasBookmark: boolean,
  initial: DockSearchChromeState,
  callbacks: DockSearchChromeCallbacks,
): DockSearchChromeHandle {
  const cleanups: Array<() => void> = [];
  let destroyed = false;

  const root = document.createElement("div");
  root.setAttribute("data-basalt-dock-search", "");
  root.className =
    "flex h-full min-h-0 flex-col text-[var(--sat-text-primary)]";

  const top = document.createElement("div");
  top.className = "flex flex-col gap-1.5 px-2 pt-2 pb-1";

  const inputWrap = document.createElement("div");
  inputWrap.className =
    "flex h-7 items-center gap-1 rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 focus-within:border-[var(--sat-accent-primary)]";
  const input = mountVanillaInput({
    ariaLabel: "Search in vault (dock)",
    value: initial.query,
    className:
      "min-w-0 flex-1 border-0 bg-transparent sat-type-body text-[var(--sat-text-primary)] outline-none placeholder:text-[var(--sat-text-muted)]",
    attributes: { placeholder: "Search in vault…", spellcheck: "false" },
    onValueChange: (value) => callbacks.onQueryChange(value),
  });
  cleanups.push(() => input.destroy());
  input.element.addEventListener("keydown", (event) => {
    if ((event as KeyboardEvent).key !== "Enter") return;
    event.preventDefault();
    const value = (input.element as HTMLInputElement).value;
    callbacks.onRunSearch(value);
  });

  const clearButton = mountVanillaButton({
    type: "button",
    ariaLabel: "Clear search query",
    className: TOOLBAR_BUTTON_CLASS,
    onClick: () => {
      callbacks.onClear();
      (input.element as HTMLInputElement).focus();
    },
  });
  const clearIcon = createIconSvg("x", { size: 13 });
  if (clearIcon) clearButton.element.appendChild(clearIcon);
  cleanups.push(() => clearButton.destroy());
  inputWrap.append(input.element, clearButton.element);

  const toolbar = document.createElement("div");
  toolbar.className =
    "flex items-center justify-between text-[var(--sat-text-muted)]";
  const leftTools = document.createElement("div");
  leftTools.className = "flex items-center gap-0.5";
  const rightTools = document.createElement("div");
  rightTools.className = "flex items-center gap-0.5";

  const addTooltip = (triggerEl: HTMLElement, text: string): void => {
    const tip = mountVanillaTooltip({ triggerEl, text, side: "bottom" });
    cleanups.push(() => tip.destroy());
  };

  const optionControls = SEARCH_OPTION_TOGGLES.map((entry) => {
    const toggle = mountVanillaToggle({
      ariaLabel: entry.label,
      pressed: Boolean(initial.searchOptions[entry.option]),
      className: OPTION_TOGGLE_CLASS,
      onPressedChange: () => callbacks.onToggleOption(entry.option),
    });
    toggle.element.textContent = entry.glyph;
    addTooltip(toggle.element, entry.tip);
    cleanups.push(() => toggle.destroy());
    leftTools.appendChild(toggle.element);
    return { entry, toggle };
  });

  const divider = document.createElement("span");
  divider.className = "mx-0.5 h-3.5 border-l border-[var(--sat-layout-border)]";
  leftTools.appendChild(divider);

  const collapseBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Collapse all results",
    className: TOOLBAR_BUTTON_CLASS,
    onClick: () => callbacks.onToggleCollapseAll(),
  });
  cleanups.push(() => collapseBtn.destroy());
  addTooltip(collapseBtn.element, "Collapse all results");
  leftTools.appendChild(collapseBtn.element);

  const showMoreToggle = mountVanillaToggle({
    ariaLabel: "Show more context",
    pressed: initial.showMoreContext,
    className: OPTION_TOGGLE_CLASS,
    onPressedChange: () => callbacks.onToggleShowMoreContext(),
  });
  const showMoreIcon = createIconSvg("notes", { size: 14 });
  if (showMoreIcon) showMoreToggle.element.appendChild(showMoreIcon);
  cleanups.push(() => showMoreToggle.destroy());
  addTooltip(showMoreToggle.element, "Show more context");
  leftTools.appendChild(showMoreToggle.element);

  const sortMenu: VanillaMenu = mountVanillaMenu({
    open: false,
    side: "bottom",
    align: "start",
    sideOffset: 4,
    ariaLabel: "Change sort order",
    triggerClassName: TOOLBAR_BUTTON_CLASS,
    contentAttributes: { "aria-label": "Sort search results" },
    className:
      "z-50 w-44 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 sat-type-compact shadow-[var(--sat-shadow-lg)]",
    items: buildSortItems(initial.sortOrder),
    onOpenChange: (open) => sortMenu.setOpen(open),
    onAction: (value) => {
      sortMenu.setOpen(false);
      callbacks.onSetSortOrder(value as SearchSortOrder);
    },
  });
  cleanups.push(() => sortMenu.destroy());
  if (sortMenu.trigger) {
    const sortIcon = createIconSvg("arrows-sort", { size: 14 });
    if (sortIcon) sortMenu.trigger.appendChild(sortIcon);
    addTooltip(sortMenu.trigger, "Change sort order");
    leftTools.appendChild(sortMenu.trigger);
  }

  let bookmarkBtn: VanillaControl<VanillaButtonOptions> | null = null;
  if (hasBookmark) {
    bookmarkBtn = mountVanillaButton({
      type: "button",
      ariaLabel: "Bookmark this search",
      className: TOOLBAR_BUTTON_CLASS,
      onClick: () => callbacks.onBookmark(),
    });
    const bookmarkIcon = createIconSvg("bookmark", { size: 14 });
    if (bookmarkIcon) bookmarkBtn.element.appendChild(bookmarkIcon);
    cleanups.push(() => bookmarkBtn?.destroy());
    addTooltip(bookmarkBtn.element, "Bookmark this search");
    rightTools.appendChild(bookmarkBtn.element);
  }

  const copyBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Copy search results",
    className: TOOLBAR_BUTTON_CLASS,
    onClick: () => callbacks.onCopy(),
  });
  cleanups.push(() => copyBtn.destroy());
  addTooltip(copyBtn.element, "Copy search results");
  rightTools.appendChild(copyBtn.element);

  toolbar.append(leftTools, rightTools);

  const status = document.createElement("div");
  status.className =
    "flex items-center gap-1.5 px-0.5 sat-type-micro text-[var(--sat-text-muted)]";

  top.append(inputWrap, toolbar, status);

  const scrollEl = document.createElement("div");
  scrollEl.className =
    "flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-1 pb-2 basalt-slim-scroll";
  const innerEl = document.createElement("div");
  innerEl.style.position = "relative";
  innerEl.style.width = "100%";
  scrollEl.appendChild(innerEl);

  root.append(top, scrollEl);
  containerEl.replaceChildren(root);

  let lastCollapseAll = initial.collapseAll;
  let lastSortOrder = initial.sortOrder;
  let lastCopied: boolean | null = null;
  let collapseIconRendered = false;

  const renderCopyIcon = (copied: boolean): void => {
    const icon = createIconSvg(copied ? "check" : "copy", {
      size: 14,
      className: copied ? "text-[var(--sat-accent-primary)]" : undefined,
    });
    copyBtn.element.replaceChildren(...(icon ? [icon] : []));
  };

  const update = (state: DockSearchChromeState): void => {
    if (destroyed) return;
    input.update({ value: state.query });
    for (const { entry, toggle } of optionControls) {
      toggle.update({ pressed: Boolean(state.searchOptions[entry.option]) });
    }
    collapseBtn.update({
      ariaLabel: state.collapseAll
        ? "Expand all results"
        : "Collapse all results",
      disabled: !state.hasResults,
    });
    if (!collapseIconRendered || lastCollapseAll !== state.collapseAll) {
      lastCollapseAll = state.collapseAll;
      collapseIconRendered = true;
      const icon = createIconSvg(
        state.collapseAll ? "fold-down" : "fold",
        { size: 14 },
      );
      collapseBtn.element.replaceChildren(...(icon ? [icon] : []));
    }
    showMoreToggle.update({ pressed: state.showMoreContext });
    if (lastSortOrder !== state.sortOrder) {
      lastSortOrder = state.sortOrder;
      sortMenu.update({ items: buildSortItems(state.sortOrder) });
    }
    if (bookmarkBtn) {
      bookmarkBtn.update({ disabled: state.query.trim().length === 0 });
    }
    copyBtn.update({ disabled: !state.hasResults });
    if (
      lastCopied !== state.copied ||
      copyBtn.element.childElementCount === 0
    ) {
      lastCopied = state.copied;
      renderCopyIcon(state.copied);
    }

    const showStatus =
      state.loading ||
      Boolean(state.error) ||
      state.query.trim().length >= 2;
    status.hidden = !showStatus;
    status.replaceChildren();
    if (!showStatus) return;
    if (state.loading) {
      const spinner = createIconSvg("loader2", {
        size: 12,
        className: "animate-spin",
      });
      const span = document.createElement("span");
      span.className = "flex items-center gap-1.5";
      if (spinner) span.appendChild(spinner);
      span.append(document.createTextNode("Searching…"));
      status.appendChild(span);
    } else if (state.error) {
      const error = document.createElement("span");
      error.className = "text-[var(--sat-state-danger)]";
      error.textContent = state.error;
      status.appendChild(error);
    } else if (!state.hasResults) {
      const empty = document.createElement("span");
      empty.textContent = "No matches found";
      status.appendChild(empty);
    } else {
      const summary = document.createElement("span");
      summary.textContent = `${state.totalHits} ${state.totalHits === 1 ? "note" : "notes"} (${state.totalMatches} ${state.totalMatches === 1 ? "match" : "matches"})`;
      status.appendChild(summary);
    }
  };

  update(initial);

  return {
    root,
    scrollEl,
    innerEl,
    update,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (let index = cleanups.length - 1; index >= 0; index -= 1) {
        cleanups[index]!();
      }
      cleanups.length = 0;
      root.remove();
    },
  };
}
