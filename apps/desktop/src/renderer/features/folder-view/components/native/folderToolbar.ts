import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaInput,
  mountVanillaMenu,
  mountVanillaSegmentedControl,
  mountVanillaToggle,
  type VanillaControl,
  type VanillaInputOptions,
  type VanillaMenu,
  type VanillaMenuEntry,
  type VanillaSegmentedControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { folderUriFor } from "@workspace/utils";
import { DisposableStore } from "@workspace/utils/pure";
import type { ViewLeafHistory } from "@workspace/app-api";
import {
  breadcrumbsForPath,
  mountLeafHeaderHistory,
  mountLeafPath,
  type LeafPathCrumb,
} from "@workspace/ui/components/leaf-header";
import type {
  FolderPathRow,
  FolderViewLayout,
  FolderViewSort,
  FolderViewSortField,
} from "../../types";
import { mountFolderNewMenu } from "./folderNewMenu";
import {
  mountFolderSelectionControls,
  type FolderSelectionControlsHandle,
} from "./folderSelectionControls";

const TEXT_BUTTON_CLASS =
  "inline-flex h-6 items-center gap-1 rounded-[var(--sat-radius-md)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]";
const TOGGLE_CLASS =
  "inline-flex size-6 items-center justify-center rounded-[var(--sat-radius-md)] border border-transparent bg-transparent text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] data-[pressed]:bg-[var(--sat-surface-3)] data-[pressed]:text-[var(--sat-text-primary)]";
const MENU_CLASS =
  "z-50 min-w-44 max-h-[min(var(--available-height),calc(100vh-1.5rem))] overflow-x-hidden overflow-y-auto overscroll-contain rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none";

const SORT_FIELDS: readonly { field: FolderViewSortField; label: string }[] =
  Object.freeze([
    { field: "name", label: "Name" },
    { field: "modified", label: "Modified" },
    { field: "created", label: "Created" },
    { field: "kind", label: "Kind" },
    { field: "manual", label: "Manual" },
  ]);

export interface FolderToolbarSelectionOptions {
  readonly getSelectedPaths: () => readonly string[];
  readonly getRows: () => readonly FolderPathRow[];
  readonly listFolders?: () => readonly string[] | undefined;
  readonly onMove: (sourcePaths: string[], folderPath: string) => void;
  readonly onDelete: () => void;
  readonly onClear: () => void;
  readonly onSelectAll: () => void;
}

export interface FolderToolbarState {
  readonly folderPath: string;
  readonly search: string;
  readonly layout: FolderViewLayout;
  readonly sort: FolderViewSort;
  readonly foldersFirst: boolean;
}

export interface FolderToolbarOptions extends FolderToolbarState {
  readonly leaf?: ViewLeafHistory;
  readonly currentOrder: () => readonly string[];
  readonly onSearch: (value: string) => void;
  readonly onLayoutChange: (layout: FolderViewLayout) => void;
  readonly onSortChange: (
    sort: FolderViewSort,
    manualOrder?: readonly string[],
  ) => void;
  readonly onToggleFoldersFirst: () => void;
  readonly onReset: () => Promise<void> | void;
  readonly onRefresh: () => Promise<void> | void;
  readonly onNavigateFolder: (folderUri: string, event?: MouseEvent) => void;
  readonly onCreateNote: () => Promise<unknown> | void;
  readonly onCreateFolder: (name: string) => Promise<unknown> | void;
  readonly onRevealFolder?: (folderPath: string) => void;
  readonly onNotice: (message: string) => void;
  readonly selection?: FolderToolbarSelectionOptions;
}

export interface FolderToolbarHandle {
  readonly element: HTMLDivElement;
  update(next: Partial<FolderToolbarState>): void;
  syncSelection(): void;
  destroy(): void;
}

/** Native single-row folder toolbar, search row, and selection swap. */
export function mountFolderToolbar(
  initial: FolderToolbarOptions,
): FolderToolbarHandle {
  const disposables = new DisposableStore();
  let state: FolderToolbarState = {
    folderPath: initial.folderPath,
    search: initial.search,
    layout: initial.layout,
    sort: { ...initial.sort },
    foldersFirst: initial.foldersFirst,
  };
  const getOptions = (): FolderToolbarOptions => ({
    ...initial,
    ...state,
  });
  let destroyed = false;
  let searchOpen = false;
  let searchControl: VanillaControl<VanillaInputOptions> | null = null;
  let selectionHandle: FolderSelectionControlsHandle | null = null;

  const root = document.createElement("div");
  root.className = "shrink-0";
  const normalWrap = document.createElement("div");
  root.appendChild(normalWrap);

  const bar = document.createElement("div");
  bar.dataset.folderToolbar = "true";
  bar.className =
    "flex h-[var(--sat-chrome-header-height)] items-center gap-2 px-3";
  normalWrap.appendChild(bar);

  const left = document.createElement("div");
  left.className = "flex min-w-0 flex-1 items-center gap-1";
  const history = initial.leaf ? mountLeafHeaderHistory(initial.leaf) : null;
  if (history) {
    disposables.add(() => history.destroy());
    left.appendChild(history.element);
  }
  const initialPath = breadcrumbsForPath(state.folderPath);
  const pathHandle = mountLeafPath({
    crumbs: initialPath.crumbs,
    title: { text: initialPath.lastSegment || "Vault" },
    onCrumbClick: (crumb: LeafPathCrumb, event: MouseEvent) => {
      getOptions().onNavigateFolder(folderUriFor(crumb.path), event);
    },
  });
  let renderedFolderPath = state.folderPath;
  left.appendChild(pathHandle.element);
  disposables.add(() => pathHandle.destroy());

  const right = document.createElement("div");
  right.className = "ml-auto flex shrink-0 items-center gap-1";
  bar.append(left, right);

  const searchToggle = mountVanillaToggle({
    ariaLabel: "Search this folder",
    pressed: false,
    className: TOGGLE_CLASS,
    onPressedChange: () => {
      if (searchOpen && !state.search) searchOpen = false;
      else searchOpen = !searchOpen;
      syncSearchRow();
    },
  });
  const searchIcon = createIconSvg("search", { size: 14 });
  if (searchIcon) searchToggle.element.appendChild(searchIcon);
  right.appendChild(searchToggle.element);
  disposables.add(() => searchToggle.destroy());

  const buildSortItems = (): VanillaMenuEntry[] => {
    const items: VanillaMenuEntry[] = SORT_FIELDS.map(({ field, label }) => ({
      value: `sort:${field}`,
      label,
      trailingIcon:
        state.sort.field === field
          ? createIconSvg("check", { size: 13 })
          : null,
    }));
    if (state.sort.field !== "manual") {
      items.push({
        value: "direction",
        label: state.sort.direction === "asc" ? "Ascending" : "Descending",
        icon: createIconSvg(
          state.sort.direction === "asc" ? "arrow-up" : "arrow-down",
          { size: 13 },
        ),
      });
    }
    items.push({ kind: "separator" });
    items.push({
      value: "folders-first",
      label: "Folders first",
      trailingIcon: state.foldersFirst
        ? createIconSvg("check", { size: 13 })
        : null,
    });
    return items;
  };

  const sortMenu: VanillaMenu = mountVanillaMenu({
    open: false,
    side: "bottom",
    align: "end",
    sideOffset: 4,
    ariaLabel: "Sort",
    triggerClassName: TEXT_BUTTON_CLASS,
    className: MENU_CLASS,
    items: buildSortItems(),
    onOpenChange: (open) => sortMenu.setOpen(open),
    onAction: (value) => {
      sortMenu.setOpen(false);
      if (destroyed) return;
      const options = getOptions();
      if (value.startsWith("sort:")) {
        const field = value.slice("sort:".length) as FolderViewSortField;
        if (field === "manual") {
          options.onSortChange(
            { field: "manual", direction: "asc" },
            options.currentOrder(),
          );
        } else {
          options.onSortChange({ field, direction: state.sort.direction });
        }
      } else if (value === "direction") {
        options.onSortChange({
          field: state.sort.field,
          direction: state.sort.direction === "asc" ? "desc" : "asc",
        });
      } else if (value === "folders-first") {
        options.onToggleFoldersFirst();
      }
    },
  });
  if (sortMenu.trigger) {
    const sortIcon = createIconSvg("sort", { size: 13 });
    if (sortIcon) sortMenu.trigger.appendChild(sortIcon);
    const label = document.createElement("span");
    label.textContent = "Sort";
    sortMenu.trigger.appendChild(label);
    right.appendChild(sortMenu.trigger);
  }
  disposables.add(() => sortMenu.destroy());

  const layoutControl: VanillaSegmentedControl = mountVanillaSegmentedControl({
    name: "folder-layout",
    ariaLabel: "Layout",
    value: state.layout,
    className: "rounded-[var(--sat-radius-sm)]",
    items: [
      { value: "cards", text: "Cards", icon: "layout-grid" },
      { value: "list", text: "List", icon: "list" },
    ],
    onValueChange: (value) => {
      if (destroyed) return;
      if (value === "cards" || value === "list") {
        getOptions().onLayoutChange(value);
      }
    },
  });
  right.appendChild(layoutControl.element);
  disposables.add(() => layoutControl.destroy());

  const newMenu = mountFolderNewMenu({
    onCreateNote: () => getOptions().onCreateNote(),
    onCreateFolder: (name) => getOptions().onCreateFolder(name),
    onNotice: (message) => getOptions().onNotice(message),
  });
  right.appendChild(newMenu.element);
  disposables.add(() => newMenu.destroy());

  const moreMenu: VanillaMenu = mountVanillaMenu({
    open: false,
    side: "bottom",
    align: "end",
    sideOffset: 4,
    ariaLabel: "More actions",
    triggerClassName: TOGGLE_CLASS,
    className: MENU_CLASS,
    items: [],
    onOpenChange: (open) => moreMenu.setOpen(open),
    onAction: (value) => {
      moreMenu.setOpen(false);
      if (destroyed) return;
      const options = getOptions();
      if (value === "refresh") {
        void Promise.resolve(options.onRefresh()).catch((error: unknown) =>
          options.onNotice(String(error)),
        );
      } else if (value === "reveal") {
        options.onRevealFolder?.(state.folderPath);
      } else if (value === "reset") {
        void Promise.resolve(options.onReset()).catch((error: unknown) =>
          options.onNotice(String(error)),
        );
      }
    },
  });
  if (moreMenu.trigger) {
    const dots = createIconSvg("dots", { size: 14 });
    if (dots) moreMenu.trigger.appendChild(dots);
    right.appendChild(moreMenu.trigger);
  }
  disposables.add(() => moreMenu.destroy());

  const searchRow = document.createElement("div");
  searchRow.className = "px-3 pt-1.5 pb-1";
  normalWrap.appendChild(searchRow);

  const syncSearchRow = () => {
    if (destroyed) return;
    const visible = searchOpen || state.search.length > 0;
    searchToggle.update({ pressed: visible });
    if (visible && !searchControl) {
      searchRow.hidden = false;
      searchControl = mountVanillaInput({
        type: "search",
        ariaLabel: "Search in folder",
        value: state.search,
        className:
          "h-8 w-full rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2.5 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
        attributes: { placeholder: "Search…" },
        onValueChange: (value) => {
          if (value !== state.search) getOptions().onSearch(value);
        },
      });
      searchControl.element.setAttribute("aria-label", "Search in folder");
      searchControl.element.setAttribute("placeholder", "Search…");
      const read = () => {
        if (!searchControl) return;
        const value = (searchControl.element as HTMLInputElement).value;
        if (value !== state.search) getOptions().onSearch(value);
      };
      disposables.addEventListener(searchControl.element, "input", read);
      disposables.addEventListener(searchControl.element, "change", read);
      disposables.addEventListener(
        searchControl.element,
        "keydown",
        (event) => {
          if ((event as KeyboardEvent).key !== "Escape") return;
          event.preventDefault();
          searchOpen = false;
          getOptions().onSearch("");
          syncSearchRow();
        },
      );
      searchRow.appendChild(searchControl.element);
      if (searchOpen) {
        disposables.setTimeout(() => {
          (searchControl?.element as HTMLInputElement | undefined)?.focus();
        }, 0);
      }
    } else if (!visible && searchControl) {
      searchControl.destroy();
      searchControl = null;
      searchRow.replaceChildren();
      searchRow.hidden = true;
    }
  };

  const syncSortMenu = () => {
    sortMenu.update({ items: buildSortItems() });
  };

  const syncNormalDom = () => {
    if (destroyed) return;
    history?.refresh();
    if (state.folderPath !== renderedFolderPath) {
      renderedFolderPath = state.folderPath;
      const { crumbs, lastSegment } = breadcrumbsForPath(state.folderPath);
      pathHandle.update({
        crumbs,
        title: { text: lastSegment || "Vault" },
      });
    }
    layoutControl.update({ value: state.layout });
    syncSortMenu();
    const moreItems: VanillaMenuEntry[] = [
      { value: "refresh", label: "Refresh" },
    ];
    if (initial.onRevealFolder) {
      moreItems.push({
        value: "reveal",
        label: "Reveal in file explorer",
      });
    }
    moreItems.push({ kind: "separator" });
    moreItems.push({ value: "reset", label: "Reset view" });
    moreMenu.update({ items: moreItems });
    if (searchControl) {
      const el = searchControl.element as HTMLInputElement;
      if (el.value !== state.search)
        searchControl.update({ value: state.search });
    }
    syncSearchRow();
  };

  const syncSelection = () => {
    if (destroyed) return;
    const selection = initial.selection;
    if (!selection) return;
    const active = selection.getSelectedPaths().length > 0;
    if (active) {
      if (!selectionHandle) {
        selectionHandle = mountFolderSelectionControls({
          getSelectedPaths: selection.getSelectedPaths,
          getRows: selection.getRows,
          listFolders: selection.listFolders,
          onMove: selection.onMove,
          onDelete: selection.onDelete,
          onClear: selection.onClear,
          onSelectAll: selection.onSelectAll,
        });
        root.appendChild(selectionHandle.element);
      }
      normalWrap.hidden = true;
      selectionHandle.update();
    } else if (selectionHandle) {
      selectionHandle.destroy();
      selectionHandle = null;
      normalWrap.hidden = false;
    } else {
      normalWrap.hidden = false;
    }
  };

  syncNormalDom();
  syncSelection();

  return {
    element: root,
    update(next) {
      if (destroyed) return;
      const prev = state;
      state = {
        ...state,
        ...next,
        sort: next.sort ? { ...next.sort } : state.sort,
      };
      if (
        prev.sort.field !== state.sort.field ||
        prev.sort.direction !== state.sort.direction ||
        prev.foldersFirst !== state.foldersFirst ||
        prev.folderPath !== state.folderPath ||
        prev.layout !== state.layout ||
        prev.search !== state.search
      ) {
        syncNormalDom();
      }
    },
    syncSelection,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      selectionHandle?.destroy();
      selectionHandle = null;
      searchControl?.destroy();
      searchControl = null;
      disposables.dispose();
      root.remove();
    },
  };
}
