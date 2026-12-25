import { createIconSvg } from "@workspace/icons";
import { ContextKey, type KeybindingService } from "@workspace/keybindings/pure";
import { createPromptHeader, type PromptHeader } from "@workspace/ui/components/prompt";
import {
  mountVanillaButton,
  mountVanillaDialog,
  type VanillaDialog,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DIALOG_CONTENT_CLASS, DIALOG_OVERLAY_CLASS } from "@workspace/ui/lib/dialogClasses";
import { cn } from "@workspace/ui/lib/utils";
import { leafModeOrDefault, RunOnceScheduler, type LeafMode } from "@workspace/utils";

import {
  flattenMatchRows,
  type MatchRow as MatchRowData,
} from "../lib/resultRows";
import type { SearchController } from "../lib/searchController";
import type { ViewServices } from "@workspace/app-api";
import type {
  PreviewDeps,
  SearchAppLike,
  SearchChangeBatch,
} from "../types";
import {
  buildSearchFooter,
  createSearchHeaderShell,
} from "./SearchModalChrome.native";
import {
  mountSearchList,
  type SearchListRow,
} from "./SearchModalList.native";
import { mountSearchOptions } from "./SearchModalOptions.native";
import { mountSearchPreview } from "./SearchModalPreview.native";

export interface MountSearchModalOptions {
  onOpen: (path: string, target?: { line?: number; mode?: LeafMode }) => void;
  previewDeps: PreviewDeps;
  app?: SearchAppLike | null;
  keymap?: KeybindingService;
  services?: ViewServices;
}

export interface SearchModalHandle {
  update(next: Partial<Pick<MountSearchModalOptions, "onOpen" | "previewDeps">>): void;
  destroy(): void;
}

function buildListRows(matchRows: readonly MatchRowData[]): SearchListRow[] {
  const rows: SearchListRow[] = [];
  let path: string | null = null;
  for (const row of matchRows) {
    if (row.file.path !== path) {
      path = row.file.path;
      rows.push({
        kind: "file",
        key: `file:${row.file.path}`,
        file: row.file,
      });
    }
    rows.push({
      kind: "match",
      key: `match:${row.file.path}:${row.match.lineNumber}`,
      row,
    });
  }
  return rows;
}

export function mountSearchModal(
  options: MountSearchModalOptions,
): SearchModalHandle {
  const maybeSearch: SearchController | undefined = options.app?.search;
  let onOpen = options.onOpen;
  let previewDeps = options.previewDeps;
  const keymap = options.keymap;
  if (!maybeSearch) {
    return {
      update(next) {
        if (next.onOpen) onOpen = next.onOpen;
        if (next.previewDeps) previewDeps = next.previewDeps;
      },
      destroy() {},
    };
  }
  const search: SearchController = maybeSearch;

  let destroyed = false;
  let open = false;
  let activeQuery = search.getState().searchQuery;
  let selectedMatch: MatchRowData | undefined;
  let previousFocus: HTMLElement | null = null;
  let focusTimer: ReturnType<typeof setTimeout> | null = null;
  let scope: ReturnType<KeybindingService["pushScope"]> | null = null;
  let scopeOff: (() => void) | null = null;
  let modalContextSet = false;
  let pendingPreviewPath: string | null = null;
  let previewScheduler: RunOnceScheduler | null = null;
  let lastPreviewKey = "";
  let closeBtnLabel = "";
  let footerEscText = "";

  const { headerOuter, headerLeft, headerRight, summaryEl } =
    createSearchHeaderShell();

  const optionsHandle = mountSearchOptions((key) => {
    search.getState().toggleSearchOption(key);
  });

  const closeButton = mountVanillaButton({
    type: "button",
    ariaLabel: "Close",
    className:
      "inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)]",
    onClick: () => {
      if (activeQuery.length > 0) handleClear();
      else handleClose();
    },
  });
  const closeIcon = createIconSvg("x", { size: 14 });
  if (closeIcon) closeButton.element.appendChild(closeIcon);
  headerRight.append(summaryEl, optionsHandle.element, closeButton.element);

  const header: PromptHeader = createPromptHeader({
    leadingIcon: "search",
    placeholder: "Search in vault\u2026",
    defaultValue: activeQuery,
    hasValue: activeQuery.length > 0,
    onValueChange: (value) => applyQuery(value),
    onKeyDown: (event) => handleSearchKeys(event, 0),
    inputProps: {
      spellcheck: false,
      "aria-expanded": false,
      "aria-controls": "search-result-list",
      "aria-activedescendant": undefined,
      "aria-autocomplete": "list",
    },
  });
  headerLeft.appendChild(header.element);

  const body = document.createElement("div");
  body.className =
    "grid grid-cols-[minmax(0,440px)_minmax(0,1fr)] min-h-0";

  const list = mountSearchList({
    onOpen: (path, line) => openItem(path, line),
    onKeyDown: (event) => handleSearchKeys(event, 1),
  });

  const preview = mountSearchPreview({
    onKeyDown: (event) => handleSearchKeys(event, 2),
    views: options.services?.views,
    resolveAsset: options.services?.resolveAsset,
  });
  body.append(list.element, preview.element);

  const footerEscLabel = document.createElement("span");
  const footer = buildSearchFooter(footerEscLabel);

  let dialog!: VanillaDialog;
  dialog = mountVanillaDialog({
    open: false,
    modal: true,
    className: cn(
      DIALOG_CONTENT_CLASS,
      "sm:max-w-[min(92vw,1060px)] w-full h-[84vh] p-0 gap-0 overflow-hidden grid grid-rows-[auto_minmax(0,1fr)_auto] bg-[var(--sat-surface-1)] ring-1 ring-[var(--sat-layout-border)] shadow-2xl",
    ),
    overlayClassName: cn(
      DIALOG_OVERLAY_CLASS,
      "backdrop-blur-[6px] bg-[var(--sat-overlay-scrim)]",
    ),
    contentAttributes: { "data-search-dialog": "" },
    onOpenChange: (nextOpen) => {
      if (!nextOpen) search.getState().closeSearch();
    },
    onContentChange: (content) => {
      if (content) content.append(headerOuter, body, footer);
    },
  });

  function captureFocus(): void {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== document.documentElement
    ) {
      previousFocus = active;
    }
  }

  function restoreFocus(): void {
    const target = previousFocus;
    previousFocus = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }

  function clearFocusTimer(): void {
    if (focusTimer !== null) {
      clearTimeout(focusTimer);
      focusTimer = null;
    }
  }

  function registerScope(): void {
    if (!keymap || scope) return;
    keymap.setContext(ContextKey.ModalOpen, true);
    modalContextSet = true;
    scope = keymap.pushScope(undefined, "SearchModal", true);
    scopeOff = scope.register("Escape", (event) => {
      const input = header.inputElement;
      if (input.value !== "") {
        event.preventDefault();
        clearInput();
        return true;
      }
      event.preventDefault();
      search.getState().closeSearch();
      return true;
    });
  }

  function unregisterScope(): void {
    if (!keymap) return;
    scopeOff?.();
    scopeOff = null;
    if (scope) {
      keymap.popScope(scope);
      scope = null;
    }
    if (modalContextSet) {
      keymap.setContext(ContextKey.ModalOpen, false);
      modalContextSet = false;
    }
  }

  function cancelPreviewSchedule(): void {
    pendingPreviewPath = null;
    previewScheduler?.cancel();
  }

  function getPreviewScheduler(): RunOnceScheduler {
    if (previewScheduler && !previewScheduler.isDisposed) return previewScheduler;
    previewScheduler = new RunOnceScheduler(() => {
      const pending = pendingPreviewPath;
      if (pending) void search.getState().loadPreview(pending);
    }, 70);
    return previewScheduler;
  }

  function updatePreviewLoad(
    targetPath: string | undefined,
    previewPath: string | null,
    previewText: string | null,
  ): void {
    cancelPreviewSchedule();
    if (!targetPath) return;
    if (previewPath === targetPath && previewText !== null) return;
    const isCached =
      search.getState().previewCache[targetPath] !== undefined;
    if (isCached) {
      void search.getState().loadPreview(targetPath);
      return;
    }
    pendingPreviewPath = targetPath;
    getPreviewScheduler().schedule();
  }

  function applyQuery(query: string): void {
    activeQuery = query;
    const store = search.getState();
    store.setSearchQuery(query);
    void store.runSearch(query);
    syncFromStore();
  }

  function clearInput(): void {
    header.setQuery("");
    applyQuery("");
  }

  function handleClear(): void {
    clearInput();
    header.focus();
  }

  function handleClose(): void {
    search.getState().closeSearch();
  }

  function openSelected(mode: LeafMode = "current"): void {
    if (!selectedMatch) return;
    onOpen(selectedMatch.file.path, {
      line: selectedMatch.match.lineNumber,
      mode,
    });
    search.getState().closeSearch();
  }

  function openItem(path: string, line: number): void {
    onOpen(path, { line });
    search.getState().closeSearch();
  }

  function handleSearchKeys(event: KeyboardEvent, origin: 0 | 1 | 2): void {
    const store = search.getState();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      store.searchSelectNext();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      store.searchSelectPrev();
    } else if (event.key === "Escape") {
      if (header.inputElement.value !== "") {
        event.preventDefault();
        event.stopPropagation();
        clearInput();
      } else {
        event.preventDefault();
        event.stopPropagation();
        store.closeSearch();
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      openSelected(leafModeOrDefault(event));
    } else if (event.key === "Tab") {
      event.preventDefault();
      const stops = [header.inputElement, list.element, preview.focusTarget];
      const next = (origin + (event.shiftKey ? stops.length - 1 : 1)) % stops.length;
      stops[next]?.focus();
    }
  }

  function syncFromStore(): void {
    if (destroyed) return;
    const state = search.getState();
    if (state.isSearchOpen !== open) {
      if (state.isSearchOpen) {
        captureFocus();
        open = true;
        activeQuery = state.searchQuery;
        header.setQuery(activeQuery);
        lastPreviewKey = "";
        dialog.setOpen(true);
        registerScope();
        clearFocusTimer();
        focusTimer = setTimeout(() => {
          focusTimer = null;
          if (!destroyed && open) header.focus();
        }, 0);
      } else {
        open = false;
        cancelPreviewSchedule();
        clearFocusTimer();
        unregisterScope();
        dialog.setOpen(false);
        preview.update({
          selectedMatch: undefined,
          query: activeQuery,
          previewPath: null,
          previewText: null,
          isPreviewLoading: false,
          previewError: null,
          previewDeps,
        });
        restoreFocus();
      }
    }
    if (!open) return;

    if (state.searchQuery !== activeQuery) {
      activeQuery = state.searchQuery;
      header.setQuery(activeQuery);
    }

    const matchRows = flattenMatchRows(state.searchResults);
    selectedMatch = matchRows[state.searchSelectedIndex];
    const listRows = buildListRows(matchRows);
    const selectedRowIndex = listRows.findIndex(
      (item) => item.kind === "match" && item.row.gi === state.searchSelectedIndex,
    );

    const loading = state.isSearchLoading;
    header.update({
      isLoading: loading,
      hasValue: activeQuery.length > 0,
      inputProps: {
        spellcheck: false,
        "aria-expanded": matchRows.length > 0,
        "aria-controls": "search-result-list",
        "aria-activedescendant": selectedMatch
          ? `search-result-${state.searchSelectedIndex}`
          : undefined,
        "aria-autocomplete": "list",
      },
    });

    const summary =
      matchRows.length === 0
        ? null
        : `${matchRows.length} ${matchRows.length === 1 ? "match" : "matches"} \u00b7 ${state.searchResults.length} ${state.searchResults.length === 1 ? "note" : "notes"}`;
    summaryEl.hidden = summary === null;
    summaryEl.textContent = summary ?? "";

    const nextCloseLabel = activeQuery.length > 0 ? "Clear search" : "Close";
    if (nextCloseLabel !== closeBtnLabel) {
      closeBtnLabel = nextCloseLabel;
      closeButton.update({ ariaLabel: nextCloseLabel });
    }
    const nextFooterEsc = activeQuery.length > 0 ? "clear" : "close";
    if (nextFooterEsc !== footerEscText) {
      footerEscText = nextFooterEsc;
      footerEscLabel.textContent = nextFooterEsc;
    }

    optionsHandle.update(state.searchOptions);

    const emptyText = state.searchError
      ? state.searchError
      : listRows.length === 0
        ? loading
          ? "Searching\u2026"
          : activeQuery
            ? "No results found"
            : "Search your vault"
        : null;

    list.update({
      rows: listRows,
      selectedIndex: state.searchSelectedIndex,
      selectedRowIndex,
      query: activeQuery,
      emptyText,
    });

    preview.update({
      selectedMatch,
      query: activeQuery,
      previewPath: state.previewPath,
      previewText: state.previewText,
      isPreviewLoading: state.isPreviewLoading,
      previewError: state.previewError,
      previewDeps,
    });

    const targetPath = selectedMatch?.file.path;
    const previewKey = `${targetPath ?? ""}\u0000${state.previewPath ?? ""}\u0000${state.previewText !== null ? "1" : "0"}`;
    if (previewKey !== lastPreviewKey) {
      lastPreviewKey = previewKey;
      updatePreviewLoad(targetPath, state.previewPath, state.previewText);
    }
  }

  const events = options.app?.events;
  const offs: Array<() => void> = [];
  if (events) {
    const apply = (batch: SearchChangeBatch) =>
      search.getState().applyVaultBatch(batch);
    const applyBlind = () => apply({ truncated: true, paths: [] });
    offs.push(
      events.on("vault:changed", apply),
      events.on("vault:external-changed", apply),
      events.on("vault:structure-changed", apply),
      events.on("vault:links-changed", apply),
      events.on("vault:revalidated", applyBlind),
      events.on("vault:indexing-complete", applyBlind),
    );
  }

  const unsubscribe = search.subscribe(() => syncFromStore());
  syncFromStore();

  return {
    update(next) {
      if (next.onOpen) onOpen = next.onOpen;
      if (next.previewDeps) {
        previewDeps = next.previewDeps;
        syncFromStore();
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      for (const off of offs) off();
      offs.length = 0;
      cancelPreviewSchedule();
      previewScheduler?.dispose();
      previewScheduler = null;
      clearFocusTimer();
      unregisterScope();
      dialog.destroy();
      optionsHandle.destroy();
      closeButton.destroy();
      header.destroy();
      list.destroy();
      preview.destroy();
      if (open) {
        open = false;
        restoreFocus();
      }
    },
  };
}
