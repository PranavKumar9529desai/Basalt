/**
 * Native Vanilla TS + Signal Bases toolbar (ADR-0151): view config, result
 * count, filter/sort/group/properties popovers, search toggle/input, New, and
 * the overflow actions menu update in place without rebuilding focus-bearing
 * controls.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaMenu,
  mountVanillaToggle,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { bindShow, bindText } from "@workspace/ui/lib/dom-signals";
import {
  DisposableStore,
  computed,
  effect,
  signal,
} from "@workspace/utils/pure";
import { openBasesNote } from "../../lib/noteActions";
import { basesServices } from "../../lib/basesHost";
import { exportCsv } from "../../lib/table";
import type { BaseResult, ExtendedBaseConfigPatch } from "../../types";
import type { BaseSort } from "../ListBody.helpers";
import { mountFilterBuilderPopover } from "./filterBuilder";
import { bindInputChangeFallback } from "./inputBridge";
import { mountPropertiesPicker } from "./propertiesPicker";
import { mountGroupPopover, mountSortPopover } from "./sortGroupPopover";
import { mountViewConfigPopover } from "./viewConfig";

export interface NativeBasesToolbarInput {
  path?: string;
  result: BaseResult | null;
  search: string;
  onSearch: (value: string) => void;
  onView: (name: string) => void;
  onNotice: (message: string) => void;
  patch: (change: ExtendedBaseConfigPatch) => Promise<void>;
  newItem: () => Promise<{ matched: boolean; partial: boolean }>;
  activeViewType?: string;
  activeSort?: BaseSort[];
  onRefresh?: () => Promise<void> | void;
  selectedPaths?: readonly string[];
  onClearSelection?: () => void;
}

export interface NativeBasesToolbarHandle {
  readonly element: HTMLElement;
  readonly disposables: DisposableStore;
  update(next: NativeBasesToolbarInput): void;
  destroy(): void;
}

function listFolders(): string[] {
  return basesServices()?.listFolders?.() ?? [];
}

export function mountBasesToolbar(
  initial: NativeBasesToolbarInput,
  container?: HTMLElement,
): NativeBasesToolbarHandle {
  const disposables = new DisposableStore();
  let current = { ...initial };
  const resultSig = signal<BaseResult | null>(initial.result);
  const activeSortSig = signal<BaseSort[]>(
    initial.activeSort ?? initial.result?.view_state.sort ?? [],
  );
  const searchSig = signal(initial.search);
  const searchOpenSig = signal(false);
  const selectedPathsSig = signal<readonly string[]>(
    initial.selectedPaths ?? [],
  );
  const patchError = (err: unknown) => current.onNotice(String(err));

  const root = document.createElement("div");
  root.className = "shrink-0";
  const row = document.createElement("div");
  row.className = "flex h-9 items-center gap-1.5 px-3";

  let activeViewType = initial.activeViewType;
  let viewConfig: ReturnType<typeof mountViewConfigPopover> | null = null;
  const mountViewConfig = () => {
    viewConfig?.destroy();
    viewConfig = mountViewConfigPopover({
      result: resultSig,
      activeViewType:
        activeViewType ?? resultSig.get()?.view_type ?? "cards",
      onView: (name) => current.onView(name),
      patch: (change) => current.patch(change),
      onNotice: (msg) => current.onNotice(msg),
      container,
    });
    return viewConfig.element;
  };
  const viewConfigSlot = document.createElement("span");
  viewConfigSlot.className = "inline-flex";
  viewConfigSlot.appendChild(mountViewConfig());
  row.appendChild(viewConfigSlot);

  const countEl = document.createElement("span");
  countEl.className =
    "inline-flex min-w-0 items-center sat-type-micro tabular-nums text-[var(--sat-text-faint)]";
  const countTextEl = document.createElement("span");
  countTextEl.className = "truncate";
  const countSep = document.createElement("span");
  countSep.setAttribute("aria-hidden", "true");
  const clearSelectionButton = mountVanillaButton({
    type: "button",
    ariaLabel: "Clear selection",
    className:
      "inline-flex cursor-pointer items-center rounded-[var(--sat-radius-sm)] px-1 sat-type-micro text-[var(--sat-text-muted)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)]",
    onClick: () => current.onClearSelection?.(),
  });
  countEl.append(countTextEl, countSep, clearSelectionButton.element);
  disposables.add(() => clearSelectionButton.destroy());
  const hasSelection = () => selectedPathsSig.get().length > 0;
  bindShow(countSep, hasSelection, disposables);
  bindShow(clearSelectionButton.element, hasSelection, disposables);
  disposables.add(
    effect(() => {
      const selected = hasSelection();
      countSep.textContent = selected ? " · " : "";
      clearSelectionButton.element.textContent = selected ? "Clear" : "";
    }),
  );
  const countSig = computed(() => {
    const selected = selectedPathsSig.get();
    if (selected.length > 0) return `${selected.length} selected`;
    const res = resultSig.get();
    if (!res) return "";
    const search = searchSig.get();
    return res.truncated || search.trim().length > 0
      ? `Showing ${res.shown} of ${res.total}`
      : `${res.total} results`;
  });
  bindText(countTextEl, countSig, disposables);
  row.appendChild(countEl);

  const actions = document.createElement("div");
  actions.className = "ml-auto flex shrink-0 items-center gap-1";
  row.appendChild(actions);

  const filter = mountFilterBuilderPopover({
    result: resultSig,
    patch: (change) => current.patch(change),
    onNotice: (msg) => current.onNotice(msg),
    listFolders,
    container,
  });
  actions.appendChild(filter.element);
  disposables.add(() => filter.destroy());

  const sort = mountSortPopover({
    result: resultSig,
    activeSort: activeSortSig,
    patch: (change) => current.patch(change),
    onNotice: (msg) => current.onNotice(msg),
    container,
  });
  actions.appendChild(sort.element);
  disposables.add(() => sort.destroy());

  const group = mountGroupPopover({
    result: resultSig,
    patch: (change) => current.patch(change),
    onNotice: (msg) => current.onNotice(msg),
    container,
  });
  actions.appendChild(group.element);
  disposables.add(() => group.destroy());

  const properties = mountPropertiesPicker({
    result: resultSig,
    patch: (change) => current.patch(change),
    onNotice: (msg) => current.onNotice(msg),
    container,
  });
  actions.appendChild(properties.element);
  disposables.add(() => properties.destroy());

  let searchToggle: ReturnType<typeof mountVanillaToggle> | null = null;
  searchToggle = mountVanillaToggle({
    ariaLabel: "Search this view",
    className:
      "inline-flex size-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] data-[pressed]:bg-[var(--sat-surface-3)] data-[pressed]:text-[var(--sat-text-primary)]",
    pressed: false,
    onPressedChange: () => {
      const open = searchOpenSig.get();
      if (open && !searchSig.get()) searchOpenSig.set(false);
      else searchOpenSig.set(!open);
      syncSearchToggle();
    },
  });
  const searchIcon = createIconSvg("search", { size: 14 });
  if (searchIcon) searchToggle.element.appendChild(searchIcon);
  actions.appendChild(searchToggle.element);
  disposables.add(() => searchToggle?.destroy());

  const syncSearchToggle = () => {
    searchToggle?.update({
      pressed: searchOpenSig.get() || searchSig.get().length > 0,
    });
  };

  const newButton = mountVanillaButton({
    type: "button",
    ariaLabel: "New",
    className:
      "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] border border-[var(--sat-accent-fill)]/25 bg-[var(--sat-accent-fill)]/12 px-2.5 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-accent-fill)]/20",
    onClick: () => {
      void current
        .newItem()
        .then(({ matched, partial }) => {
          if (!matched) {
            current.onNotice(
              partial
                ? "Created note — some filter properties were skipped."
                : "Created note does not match the current view filters.",
            );
          }
        })
        .catch(patchError);
    },
  });
  const plusIcon = createIconSvg("plus", { size: 12 });
  if (plusIcon) newButton.element.appendChild(plusIcon);
  const newLabel = document.createElement("span");
  newLabel.textContent = "New";
  newButton.element.appendChild(newLabel);
  actions.appendChild(newButton.element);
  disposables.add(() => newButton.destroy());

  const menuTrigger = document.createElement("button");
  menuTrigger.type = "button";
  menuTrigger.setAttribute("aria-label", "More actions");
  menuTrigger.className =
    "inline-flex size-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]";
  menuTrigger.textContent = "⋮";
  const sourcePath = () =>
    current.result?.backing_base_path ?? current.path;
  const moreMenu = mountVanillaMenu({
    ariaLabel: "More actions",
    triggerEl: menuTrigger,
    align: "end",
    container,
    items: [],
    onAction: (value) => {
      if (value === "refresh") {
        void Promise.resolve(current.onRefresh?.()).catch(patchError);
      } else if (value === "export") {
        if (current.result) exportCsv(current.result);
      } else if (value === "open-source") {
        const path = sourcePath();
        if (path) openBasesNote(path);
      }
    },
  });
  const syncMenuItems = () => {
    const items = [];
    if (current.onRefresh) {
      items.push({ value: "refresh", label: "Refresh" });
    }
    items.push({
      value: "export",
      label: "Export CSV",
      disabled: !current.result,
    });
    if (sourcePath()) {
      items.push({ value: "open-source", label: "Open source" });
    }
    moreMenu.update({ items });
  };
  syncMenuItems();
  actions.appendChild(menuTrigger);
  disposables.add(() => {
    moreMenu.destroy();
    menuTrigger.remove();
  });

  const searchWrap = document.createElement("div");
  searchWrap.className = "px-3 pt-1.5 pb-2";
  const searchField = document.createElement("div");
  searchField.className = "relative flex items-center";
  const searchFieldIcon = createIconSvg("search", {
    size: 13,
    className:
      "pointer-events-none absolute left-2.5 text-[var(--sat-text-muted)]",
  });
  const searchInput = mountVanillaInput({
    ariaLabel: "Search base",
    value: initial.search,
    className:
      "h-7 w-full rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] pl-7 pr-7 sat-type-compact text-[var(--sat-text-primary)] outline-none focus:outline-none focus-visible:ring-0 placeholder:text-[var(--sat-text-muted)]",
    attributes: { placeholder: "Find…" },
    onValueChange: (next) => {
      if (searchSig.get() === next) return;
      searchSig.set(next);
      current.onSearch(next);
      syncSearchToggle();
    },
  });
  const searchInputEl = searchInput.element as HTMLInputElement;
  const searchClear = mountVanillaButton({
    type: "button",
    ariaLabel: "Clear or close search",
    className:
      "absolute right-1.5 inline-flex size-5 cursor-pointer items-center justify-center rounded-full text-[var(--sat-text-muted)] transition-colors hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => {
      if (searchSig.get().length > 0) {
        searchSig.set("");
        searchInput.update({ value: "" });
        current.onSearch("");
        syncSearchToggle();
        searchInputEl.focus();
        return;
      }
      searchOpenSig.set(false);
      syncSearchToggle();
    },
  });
  const clearIcon =
    createIconSvg("input-clear", { size: 12 }) ??
    createIconSvg("close", { size: 12 });
  if (clearIcon) searchClear.element.appendChild(clearIcon);
  disposables.add(() => searchClear.destroy());
  bindInputChangeFallback(
    searchInputEl,
    () => searchSig.get(),
    (next) => {
      searchSig.set(next);
      searchInput.update({ value: next });
      current.onSearch(next);
      syncSearchToggle();
    },
    disposables,
  );
  disposables.addEventListener(searchInputEl, "keydown", (event) => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key === "Escape") {
      keyEvent.preventDefault();
      searchSig.set("");
      searchInput.update({ value: "" });
      searchOpenSig.set(false);
      current.onSearch("");
      syncSearchToggle();
    }
  });
  if (searchFieldIcon) searchField.appendChild(searchFieldIcon);
  searchField.append(searchInputEl, searchClear.element);
  searchWrap.appendChild(searchField);
  disposables.add(() => searchInput.destroy());
  bindShow(
    searchWrap,
    () => searchOpenSig.get() || searchSig.get().length > 0,
    disposables,
  );
  root.append(row, searchWrap);

  disposables.add(() => viewConfig?.destroy());

  disposables.add(
    effect(() => {
      const next = searchSig.get();
      if (searchInputEl.value !== next) searchInput.update({ value: next });
      syncSearchToggle();
    }),
  );

  return {
    element: root,
    disposables,
    update(next) {
      current = { ...next };
      resultSig.set(next.result);
      activeSortSig.set(
        next.activeSort ?? next.result?.view_state.sort ?? [],
      );
      searchSig.set(next.search);
      selectedPathsSig.set(next.selectedPaths ?? []);
      const nextViewType = next.activeViewType;
      if (nextViewType !== activeViewType) {
        activeViewType = nextViewType;
        viewConfig?.setViewType(nextViewType ?? next.result?.view_type ?? "cards");
      }
      syncMenuItems();
      syncSearchToggle();
    },
    destroy() {
      disposables.dispose();
      root.remove();
    },
  };
}
