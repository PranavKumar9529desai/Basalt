/**
 * Native Tags pane toolbar (ADR-0151): sort radio menu, nested-tag toggle,
 * expand/collapse all, undo, and tag filter toggle. Uses `mountVanillaMenu`,
 * `mountVanillaToggle`, `mountVanillaButton`, and `mountVanillaTooltip`.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaMenu,
  mountVanillaToggle,
  mountVanillaTooltip,
  type VanillaControl,
  type VanillaMenu,
  type VanillaMenuEntry,
  type VanillaToggleOptions,
  type VanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type { TagTreeSortOrder } from "../lib/tagTree";

const TOOLBAR_BUTTON_CLASS =
  "inline-flex size-6 items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] cursor-pointer select-none outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)] transition-colors";
const TOOLBAR_ACTIVE_CLASS =
  "bg-[var(--sat-surface-3)] text-[var(--sat-accent-primary)]";

const SORT_OPTIONS: ReadonlyArray<{ value: TagTreeSortOrder; label: string }> = [
  { value: "count-desc", label: "Count (high to low)" },
  { value: "count-asc", label: "Count (low to high)" },
  { value: "name-asc", label: "Name (A to Z)" },
  { value: "name-desc", label: "Name (Z to A)" },
];

export interface TagToolbarState {
  readonly sortOrder: TagTreeSortOrder;
  readonly showNested: boolean;
  readonly expandLabel: "Collapse all" | "Expand all";
  readonly canUndo: boolean;
  readonly searchOpen: boolean;
  readonly hasFilter: boolean;
}

export interface TagToolbarCallbacks {
  onSortChange(order: TagTreeSortOrder): void;
  onToggleNested(): void;
  onToggleExpand(): void;
  onUndo(): void;
  onToggleSearch(): void;
}

export interface TagToolbarHandle {
  readonly element: HTMLDivElement;
  sync(state: TagToolbarState): void;
  destroy(): void;
}

function makeIcon(name: string): SVGSVGElement | null {
  return createIconSvg(name, { size: 14, stroke: 1.5 });
}

function sortItems(sortOrder: TagTreeSortOrder): VanillaMenuEntry[] {
  return SORT_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
    trailingIcon:
      option.value === sortOrder
        ? createIconSvg("check", {
            size: 13,
            stroke: 1.5,
            className: "shrink-0 text-[var(--sat-accent-primary)]",
          })
        : null,
  }));
}

export function mountTagToolbar(
  containerEl: HTMLElement,
  initial: TagToolbarState,
  callbacks: TagToolbarCallbacks,
): TagToolbarHandle {
  let state = initial;
  let disposed = false;
  let menuOpen = false;
  let lastSort: TagTreeSortOrder | null = null;
  let lastExpandLabel: string | null = null;
  let lastCanUndo: boolean | null = null;
  let lastNested: boolean | null = null;
  let lastSearch: boolean | null = null;
  let lastHasFilter: boolean | null = null;

  const element = document.createElement("div");
  element.className = "flex items-center gap-0.5";

  let sortMenu: VanillaMenu | null = null;
  sortMenu = mountVanillaMenu({
    open: false,
    side: "bottom",
    align: "end",
    sideOffset: 4,
    ariaLabel: "Change sort order",
    triggerClassName: TOOLBAR_BUTTON_CLASS,
    className:
      "z-50 min-w-44 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none",
    items: sortItems(initial.sortOrder),
    onOpenChange: (nextOpen) => {
      menuOpen = nextOpen;
      sortMenu?.setOpen(nextOpen);
    },
    onAction: (value) => {
      menuOpen = false;
      sortMenu?.setOpen(false);
      if (!disposed) callbacks.onSortChange(value as TagTreeSortOrder);
    },
  });
  const sortTrigger = sortMenu.trigger;
  if (sortTrigger) {
    const icon = makeIcon("arrows-sort");
    if (icon) sortTrigger.appendChild(icon);
  }
  const sortTooltip: VanillaTooltip | null = sortTrigger
    ? mountVanillaTooltip({
        triggerEl: sortTrigger,
        text: "Change sort order",
        side: "bottom",
        sideOffset: 4,
      })
    : null;
  if (sortTrigger) element.appendChild(sortTrigger);

  const nestedToggle = mountVanillaToggle({
    ariaLabel: "Toggle nested tags",
    pressed: initial.showNested,
    className: TOOLBAR_BUTTON_CLASS,
    onPressedChange: () => {
      if (!disposed) callbacks.onToggleNested();
    },
  });
  const nestedIcon = makeIcon("list-tree");
  if (nestedIcon) nestedToggle.element.appendChild(nestedIcon);
  const nestedTooltip = mountVanillaTooltip({
    triggerEl: nestedToggle.element,
    text: initial.showNested ? "Hide nested tags" : "Show nested tags",
    side: "bottom",
    sideOffset: 4,
  });
  const nestedControl = nestedToggle as VanillaControl<VanillaToggleOptions>;
  element.appendChild(nestedToggle.element);

  const expandButton = mountVanillaButton({
    type: "button",
    ariaLabel: initial.expandLabel,
    className: TOOLBAR_BUTTON_CLASS,
    onClick: () => {
      if (!disposed) callbacks.onToggleExpand();
    },
  });
  const expandTooltip = mountVanillaTooltip({
    triggerEl: expandButton.element,
    text: initial.expandLabel,
    side: "bottom",
    sideOffset: 4,
  });
  element.appendChild(expandButton.element);

  const undoButton = mountVanillaButton({
    type: "button",
    ariaLabel: "Undo last tag operation",
    className: TOOLBAR_BUTTON_CLASS,
    disabled: !initial.canUndo,
    focusableWhenDisabled: true,
    onClick: () => {
      if (!disposed) callbacks.onUndo();
    },
  });
  const undoIcon = makeIcon("arrow-back-up");
  if (undoIcon) undoButton.element.appendChild(undoIcon);
  const undoTooltip = mountVanillaTooltip({
    triggerEl: undoButton.element,
    text: "Undo last tag operation",
    side: "bottom",
    sideOffset: 4,
  });
  element.appendChild(undoButton.element);

  const searchToggle = mountVanillaToggle({
    ariaLabel: "Toggle tag filter",
    pressed: initial.searchOpen,
    className: TOOLBAR_BUTTON_CLASS,
    onPressedChange: () => {
      if (!disposed) callbacks.onToggleSearch();
    },
  });
  const searchIcon = makeIcon("search");
  if (searchIcon) searchToggle.element.appendChild(searchIcon);
  const searchTooltip = mountVanillaTooltip({
    triggerEl: searchToggle.element,
    text: initial.searchOpen ? "Hide tag filter" : "Filter tags",
    side: "bottom",
    sideOffset: 4,
  });
  element.appendChild(searchToggle.element);

  containerEl.appendChild(element);

  const handle: TagToolbarHandle = {
    element,
    sync(next) {
      if (disposed) return;
      state = next;
      if (lastSort !== state.sortOrder) {
        lastSort = state.sortOrder;
        sortMenu?.update({ items: sortItems(state.sortOrder) });
        if (menuOpen) sortMenu?.setOpen(true);
      }
      if (lastNested !== state.showNested) {
        lastNested = state.showNested;
        nestedControl.update({
          pressed: state.showNested,
          className: state.showNested
            ? `${TOOLBAR_BUTTON_CLASS} ${TOOLBAR_ACTIVE_CLASS}`
            : TOOLBAR_BUTTON_CLASS,
        });
        nestedTooltip.update({
          text: state.showNested ? "Hide nested tags" : "Show nested tags",
        });
      }
      if (lastExpandLabel !== state.expandLabel) {
        lastExpandLabel = state.expandLabel;
        const icon = makeIcon(
          state.expandLabel === "Collapse all" ? "fold" : "fold-down",
        );
        expandButton.element.replaceChildren(...(icon ? [icon] : []));
        expandButton.update({ ariaLabel: state.expandLabel });
        expandTooltip.update({ text: state.expandLabel });
      }
      if (lastCanUndo !== state.canUndo) {
        lastCanUndo = state.canUndo;
        undoButton.update({
          disabled: !state.canUndo,
          focusableWhenDisabled: true,
        });
      }
      if (
        lastSearch !== state.searchOpen ||
        lastHasFilter !== state.hasFilter
      ) {
        lastSearch = state.searchOpen;
        lastHasFilter = state.hasFilter;
        searchToggle.update({
          pressed: state.searchOpen,
          className:
            state.searchOpen || state.hasFilter
              ? `${TOOLBAR_BUTTON_CLASS} ${TOOLBAR_ACTIVE_CLASS}`
              : TOOLBAR_BUTTON_CLASS,
        });
        searchTooltip.update({
          text: state.searchOpen ? "Hide tag filter" : "Filter tags",
        });
      }
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      sortMenu?.destroy();
      sortMenu = null;
      sortTooltip?.destroy();
      nestedControl.destroy();
      nestedTooltip.destroy();
      expandButton.destroy();
      expandTooltip.destroy();
      undoButton.destroy();
      undoTooltip.destroy();
      searchToggle.destroy();
      searchTooltip.destroy();
      element.remove();
    },
  };
  handle.sync(initial);
  return handle;
}
