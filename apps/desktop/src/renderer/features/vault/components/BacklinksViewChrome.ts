/**
 * Header, sort menu, filter field, and error strip for the native Backlinks
 * view (ADR-0151). Extracted from `BacklinksView.native.ts` to keep both
 * modules inside the renderer file budget.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaMenu,
  mountVanillaToggle,
  mountVanillaTooltip,
  type VanillaControl,
  type VanillaInputOptions,
  type VanillaMenu,
  type VanillaMenuEntry,
  type VanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type { BacklinkSort } from "../lib/backlinkRows";

const TOOLBAR_BUTTON_CLASS =
  "inline-flex size-6 items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] cursor-pointer select-none outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)] transition-colors";
const TOOLBAR_ACTIVE_CLASS =
  "bg-[var(--sat-surface-3)] text-[var(--sat-accent-primary)]";

export interface BacklinksChromeState {
  readonly totalCount: number;
  readonly hasAnyMentions: boolean;
  readonly searchOpen: boolean;
  readonly filtering: boolean;
  readonly filter: string;
  readonly sort: BacklinkSort;
  readonly allCollapsed: boolean;
  readonly linkError: string | null;
}

export interface BacklinksChromeCallbacks {
  onToggleFilter(): void;
  onFilterChange(value: string): void;
  onFilterEscape(): void;
  onFilterClear(): void;
  onSortChange(sort: BacklinkSort): void;
  onCollapseAll(): void;
}

export interface BacklinksChromeHandle {
  sync(state: BacklinksChromeState): void;
  destroy(): void;
}

function sortMenuItems(sort: BacklinkSort): VanillaMenuEntry[] {
  const item = (value: BacklinkSort, label: string): VanillaMenuEntry => ({
    value,
    label,
    trailingIcon:
      sort === value
        ? createIconSvg("check", {
            size: 13,
            stroke: 1.5,
            className: "shrink-0 text-[var(--sat-accent-primary)]",
          })
        : null,
  });
  return [item("name", "Note name"), item("mentions", "Most mentions")];
}

export function mountBacklinksChrome(
  root: HTMLElement,
  bodyHost: HTMLElement,
  initialState: BacklinksChromeState,
  callbacks: BacklinksChromeCallbacks,
): BacklinksChromeHandle {
  let state = initialState;
  let disposed = false;
  let wasFilterShowing = false;

  const header = document.createElement("div");
  header.className = "flex h-8 shrink-0 items-center justify-between px-2";
  const titleGroup = document.createElement("div");
  titleGroup.className = "flex items-baseline gap-1.5";
  const title = document.createElement("span");
  title.className =
    "sat-type-body font-medium text-[var(--sat-text-primary)]";
  title.textContent = "Backlinks";
  const countEl = document.createElement("span");
  countEl.setAttribute("data-testid", "backlinks-total-count");
  countEl.className =
    "sat-type-micro tabular-nums text-[var(--sat-text-muted)]";
  titleGroup.append(title, countEl);
  header.appendChild(titleGroup);

  const controls = document.createElement("div");
  controls.className = "flex items-center gap-0.5";
  const filterToggle = mountVanillaToggle({
    ariaLabel: "Toggle backlinks filter",
    pressed: false,
    className: TOOLBAR_BUTTON_CLASS,
    onPressedChange: () => {
      if (!disposed) callbacks.onToggleFilter();
    },
  });
  const searchIcon = createIconSvg("search", { size: 14, stroke: 1.5 });
  if (searchIcon) filterToggle.element.appendChild(searchIcon);
  const filterTooltip = mountVanillaTooltip({
    triggerEl: filterToggle.element,
    text: "Filter backlinks",
    side: "bottom",
    sideOffset: 4,
  });

  let sortMenu: VanillaMenu | null = null;
  let sortMenuOpen = false;
  sortMenu = mountVanillaMenu({
    open: false,
    side: "bottom",
    align: "end",
    sideOffset: 4,
    ariaLabel: "Sort backlinks",
    triggerClassName: TOOLBAR_BUTTON_CLASS,
    className:
      "z-50 w-44 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none",
    items: sortMenuItems(initialState.sort),
    onOpenChange: (nextOpen) => {
      sortMenuOpen = nextOpen;
      sortMenu?.setOpen(nextOpen);
    },
    onAction: (value) => {
      sortMenuOpen = false;
      sortMenu?.setOpen(false);
      if (!disposed) callbacks.onSortChange(value as BacklinkSort);
    },
  });
  const sortTrigger = sortMenu.trigger;
  if (sortTrigger) {
    const sortIcon = createIconSvg("arrows-sort", { size: 14, stroke: 1.5 });
    if (sortIcon) sortTrigger.appendChild(sortIcon);
  }
  const sortTooltip: VanillaTooltip | null = sortTrigger
    ? mountVanillaTooltip({
        triggerEl: sortTrigger,
        text: "Sort backlinks",
        side: "bottom",
        sideOffset: 4,
      })
    : null;

  const collapseButton = mountVanillaButton({
    type: "button",
    ariaLabel: "Collapse all",
    className: TOOLBAR_BUTTON_CLASS,
    onClick: () => {
      if (!disposed) callbacks.onCollapseAll();
    },
  });
  const collapseTooltip = mountVanillaTooltip({
    triggerEl: collapseButton.element,
    text: "Collapse all",
    side: "bottom",
    sideOffset: 4,
  });
  controls.append(
    filterToggle.element,
    sortTrigger ?? document.createElement("span"),
    collapseButton.element,
  );

  const filterHost = document.createElement("div");
  filterHost.className = "shrink-0 px-2 py-1.5";
  let filterWrap: HTMLDivElement | null = null;
  let filterInput: VanillaControl<VanillaInputOptions> | null = null;
  let filterClear: ReturnType<typeof mountVanillaButton> | null = null;

  const errorEl = document.createElement("p");
  errorEl.setAttribute("role", "alert");
  errorEl.className =
    "shrink-0 px-3 pb-1 sat-type-label text-[var(--sat-state-danger)]";

  let lastSort: BacklinkSort | null = null;
  let lastCollapseLabel = "";
  let lastTotalCount = -1;
  let lastError: string | null = null;
  let lastHasAny: boolean | null = null;
  let lastSearchOpen: boolean | null = null;
  let lastFiltering: boolean | null = null;
  let lastFilter: string | null = null;

  root.insertBefore(header, bodyHost);

  const destroyFilterInput = (): void => {
    filterInput?.destroy();
    filterInput = null;
    filterClear?.destroy();
    filterClear = null;
    filterWrap?.remove();
    filterWrap = null;
  };

  const createFilterInput = (): void => {
    const wrap = document.createElement("div");
    wrap.className = "relative flex w-full items-center";
    const leading = document.createElement("span");
    leading.className =
      "pointer-events-none absolute left-2.5 flex items-center text-[var(--sat-text-muted)]";
    const leadingIcon = createIconSvg("search", { size: 13 });
    if (leadingIcon) leading.appendChild(leadingIcon);
    const input = mountVanillaInput({
      value: state.filter,
      ariaLabel: "Filter backlinks",
      className:
        "h-8 w-full rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] pl-7 pr-7 sat-type-compact text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
      attributes: { placeholder: "Filter mentions…" },
      onValueChange: (value) => {
        if (!disposed) callbacks.onFilterChange(value);
      },
    });
    const inputEl = input.element as HTMLInputElement;
    inputEl.addEventListener("input", () => {
      if (!disposed) callbacks.onFilterChange(inputEl.value);
    });
    inputEl.addEventListener("change", () => {
      if (!disposed) callbacks.onFilterChange(inputEl.value);
    });
    inputEl.addEventListener("keydown", (event) => {
      if (!disposed && (event as KeyboardEvent).key === "Escape") {
        callbacks.onFilterEscape();
      }
    });
    const clear = mountVanillaButton({
      type: "button",
      ariaLabel: "Clear search",
      className:
        "absolute right-1.5 inline-flex size-5 items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
      onClick: () => {
        if (disposed) return;
        callbacks.onFilterClear();
        input.update({ value: "" });
        inputEl.focus();
      },
    });
    const clearIcon = createIconSvg("close", { size: 12 });
    if (clearIcon) clear.element.appendChild(clearIcon);
    wrap.append(leading, inputEl, clear.element);
    filterWrap = wrap;
    filterInput = input;
    filterClear = clear;
    filterHost.replaceChildren(wrap);
  };

  const handle: BacklinksChromeHandle = {
    sync(next) {
      if (disposed) return;
      state = next;
      if (lastTotalCount !== next.totalCount) {
        lastTotalCount = next.totalCount;
        countEl.textContent = String(next.totalCount);
      }

      if (lastHasAny !== next.hasAnyMentions) {
        lastHasAny = next.hasAnyMentions;
        if (next.hasAnyMentions) header.appendChild(controls);
        else controls.remove();
      }
      if (next.hasAnyMentions) {
        if (
          lastSearchOpen !== next.searchOpen ||
          lastFiltering !== next.filtering
        ) {
          filterToggle.update({
            pressed: next.searchOpen,
            className: `${
              next.searchOpen || next.filtering
                ? `${TOOLBAR_BUTTON_CLASS} ${TOOLBAR_ACTIVE_CLASS}`
                : TOOLBAR_BUTTON_CLASS
            }`,
          });
          filterTooltip.update({
            text: next.searchOpen
              ? "Hide backlinks filter"
              : "Filter backlinks",
          });
        }
        if (lastSort !== next.sort) {
          lastSort = next.sort;
          sortMenu?.update({ items: sortMenuItems(next.sort) });
          if (sortMenuOpen) sortMenu?.setOpen(true);
        }
        const collapseLabel = next.allCollapsed
          ? "Expand all"
          : "Collapse all";
        if (lastCollapseLabel !== collapseLabel) {
          lastCollapseLabel = collapseLabel;
          const icon = createIconSvg(
            next.allCollapsed ? "fold-down" : "fold",
            { size: 14, stroke: 1.5 },
          );
          collapseButton.element.replaceChildren(...(icon ? [icon] : []));
          collapseButton.update({ ariaLabel: collapseLabel });
          collapseTooltip.update({ text: collapseLabel });
        }
      }

      const filterShowing = next.hasAnyMentions && next.searchOpen;
      if (filterShowing) {
        if (filterHost.parentElement !== root) {
          root.insertBefore(filterHost, bodyHost);
        }
        if (!filterWrap) createFilterInput();
        if (lastFilter !== next.filter) {
          filterInput?.update({ value: next.filter });
        }
        if (filterClear) filterClear.element.hidden = next.filter.length === 0;
        if (!wasFilterShowing) filterInput?.element.focus();
      } else {
        destroyFilterInput();
        filterHost.remove();
      }
      wasFilterShowing = filterShowing;

      if (next.linkError) {
        if (lastError !== next.linkError) {
          errorEl.textContent = next.linkError;
          if (errorEl.parentElement !== root) {
            root.insertBefore(errorEl, bodyHost);
          }
        }
      } else {
        errorEl.remove();
        errorEl.textContent = "";
      }

      lastSearchOpen = next.searchOpen;
      lastFiltering = next.filtering;
      lastFilter = next.filter;
      lastError = next.linkError;
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      destroyFilterInput();
      filterHost.remove();
      filterToggle.destroy();
      filterTooltip.destroy();
      sortMenu?.destroy();
      sortMenu = null;
      sortTooltip?.destroy();
      collapseButton.destroy();
      collapseTooltip.destroy();
      header.remove();
      errorEl.remove();
    },
  };
  handle.sync(initialState);
  return handle;
}
