/**
 * App-control tools: `search_modal`, `quick_switcher`, `command_palette`, `command_execute`, and `ui_state`.
 */
import { getActiveCommands } from "../../actions/activeServices";
import { getHostPresentation } from "../../app/hostPresentation";
import { getVaultPresentation } from "../../app/vaultPresentation";
import { getAppRuntime } from "../../actions/appRuntimeRef";
import { sidedockOfLeaf, tabsOfLeaf } from "../../actions/workspaceLeaves";
import { themeMode } from "@workspace/theme/manifest";

export async function searchModal(args: {
  open?: boolean;
  query?: string;
  selectedIndex?: number;
}): Promise<unknown> {
  const open = args.open ?? true;
  const searchClient = getAppRuntime()?.app.search;
  if (!searchClient) {
    return { open: false, query: "", selectedIndex: 0, totalHits: 0 };
  }
  const store = searchClient.getState();
  if (open) {
    if (args.query !== undefined) {
      if (args.query === "") {
        store.openSearch();
      } else {
        await store.openSearchWithQuery(args.query);
      }
    } else if (!store.isSearchOpen) {
      store.openSearch();
    }
    if (
      typeof args.selectedIndex === "number" &&
      Number.isFinite(args.selectedIndex)
    ) {
      const results = searchClient.getState().searchResults;
      const totalRows = results.reduce((acc, f) => acc + f.matches.length, 0);
      const target =
        totalRows > 0
          ? Math.max(0, Math.min(Math.floor(args.selectedIndex), totalRows - 1))
          : 0;
      searchClient.setState({ searchSelectedIndex: 0 });
      for (let i = 0; i < target; i++) {
        searchClient.getState().searchSelectNext();
      }
    }
    const s = searchClient.getState();
    return {
      open: true,
      query: s.searchQuery,
      selectedIndex: s.searchSelectedIndex,
      totalHits: s.searchResults.length === 0 ? 0 : s.searchTotalHits,
    };
  }
  store.closeSearch();
  return { open: false, query: "", selectedIndex: 0, totalHits: 0 };
}

export async function quickSwitcher(args: {
  open?: boolean;
  query?: string;
}): Promise<unknown> {
  const open = args.open ?? true;
  const searchClient = getAppRuntime()?.app.search;
  if (!searchClient) {
    return { open: false, query: "" };
  }
  const store = searchClient.getState();
  if (open) {
    store.openSwitcher();
    const query = args.query ?? "";
    if (query) {
      store.setSwitcherQuery(query);
      await store.runSwitcher(query);
    }
    return { open: true, query: searchClient.getState().switcherQuery };
  }
  store.closeSwitcher();
  return { open: false, query: "" };
}

export function commandPalette(args: { open?: boolean }): unknown {
  const open = args.open ?? true;
  const palette = getHostPresentation().commandPalette;
  const store = palette.getState();
  if (open) {
    store.openPalette();
  } else {
    store.closePalette();
  }
  return { open: palette.getState().open };
}

export function commandExecute(args: {
  id: string;
  args?: unknown[];
}): unknown {
  const id = args.id.trim();
  if (!id) throw new Error("command_execute requires a non-empty `id`");
  const commandService = getActiveCommands();
  if (!commandService?.hasCommand(id)) {
    throw new Error(
      `command_execute: unknown command "${id}"; use palette_search to find registered ids`,
    );
  }
  const cmd = commandService.getAllCommands().find((entry) => entry.id === id);
  const available = commandService.isAvailable(id);
  if (!available) {
    return {
      id,
      name: cmd?.name ?? id,
      category: cmd?.category ?? null,
      available: false,
      executed: false,
      reason: "command unavailable in current context",
    };
  }
  const cmdArgs = Array.isArray(args.args) ? args.args : [];
  const executed = commandService.execute(id, ...cmdArgs);
  return {
    id,
    name: cmd?.name ?? id,
    category: cmd?.category ?? null,
    available: true,
    executed,
  };
}

function dockSnapshot(side: "left" | "right") {
  const runtime = getAppRuntime();
  if (!runtime) return { open: false, width: 0, activeView: null };
  const sidedock =
    side === "left"
      ? runtime.workspace.leftSplit
      : runtime.workspace.rightSplit;
  const active = runtime.workspace.activeLeaf;
  let activeView: string | null = null;
  if (active && sidedockOfLeaf(active) === sidedock) {
    activeView = active.viewType;
  } else {
    const dockLeaves = runtime.workspace
      .getAllLeaves()
      .filter((leaf) => sidedockOfLeaf(leaf) === sidedock);
    const paneActive = dockLeaves.find(
      (leaf) => tabsOfLeaf(leaf)?.getActiveLeaf() === leaf,
    );
    activeView = paneActive?.viewType ?? dockLeaves[0]?.viewType ?? null;
  }
  return {
    open: !sidedock.collapsed,
    width: sidedock.width,
    activeView,
  };
}

export function uiState(): unknown {
  const search = getAppRuntime()?.app.search?.getState();
  const host = getHostPresentation();
  const vault = getVaultPresentation();
  const palette = host.commandPalette.getState();
  const settingsLeaf =
    getAppRuntime()
      ?.workspace.getAllLeaves()
      .find((leaf) => leaf.viewType === "settings") ?? null;
  const settingsViewState =
    settingsLeaf?.state.viewState &&
    typeof settingsLeaf.state.viewState === "object"
      ? (settingsLeaf.state.viewState as Record<string, unknown>)
      : null;
  const settingsSection =
    typeof settingsViewState?.activeSection === "string"
      ? settingsViewState.activeSection
      : typeof settingsLeaf?.state.activeSection === "string"
        ? settingsLeaf.state.activeSection
        : null;
  const settingsSearchInput =
    settingsLeaf?.contentEl.querySelector<HTMLInputElement>(
      'input[aria-label="Search settings"]',
    ) ?? null;
  const exportDialog = vault.exportStore.getState();
  const templatePicker = vault.templates.picker.getState();
  const taskModal = vault.taskModal.getState();
  const themePicker = host.themePreview.getState();
  const lightbox = vault.lightbox.getState();
  const vaultModal = vault.vaultModal.getState();
  const focused =
    document.activeElement instanceof HTMLElement &&
    document.activeElement !== document.body
      ? document.activeElement
      : null;
  const rawTheme = host.settingsData.getRaw("theme");
  const theme =
    document.documentElement.getAttribute("data-theme") ??
    (typeof rawTheme === "string" ? rawTheme : null);
  const resolvedThemeMode =
    document.documentElement.dataset.themeMode ??
    (theme ? themeMode(theme) : null);

  return {
    theme,
    themeMode: resolvedThemeMode,
    settingsOpen: Boolean(settingsLeaf),
    settingsSection,
    quickSwitcher: {
      open: search?.isSwitcherOpen ?? false,
      query: search?.switcherQuery ?? "",
      results: search?.switcherResults.length ?? 0,
      loading: search?.isSwitcherLoading ?? false,
    },
    searchModal: {
      open: search?.isSearchOpen ?? false,
      query: search?.searchQuery ?? "",
      results: search?.searchResults.length ?? 0,
      loading: search?.isSearchLoading ?? false,
    },
    commandPalette: {
      open: palette.open,
      initialStepId: palette.initialStepId,
    },
    settings: {
      open: Boolean(settingsLeaf),
      section: settingsSection,
      searchQuery: settingsSearchInput?.value ?? "",
    },
    exportDialog: exportDialog.isOpen,
    templatePicker: templatePicker.isOpen,
    taskModal: taskModal.isOpen,
    themePicker: themePicker.isOpen,
    lightbox: {
      open: lightbox.isOpen,
      count: lightbox.items.length,
      activeIndex: lightbox.activeIndex,
    },
    fileRecovery: {
      open: vaultModal.isRecoveryOpen,
      path: vaultModal.recoveryPath,
    },
    docks: {
      left: dockSnapshot("left"),
      right: dockSnapshot("right"),
    },
    contextMenuOpen: document.querySelector('[role="menu"]') !== null,
    openDialogCount: document.querySelectorAll('[role="dialog"]').length,
    activeElement: focused
      ? {
          tag: focused.tagName.toLowerCase(),
          role: focused.getAttribute("role"),
          ariaLabel: focused.getAttribute("aria-label"),
          ariaControls: focused.getAttribute("aria-controls"),
        }
      : null,
  };
}
