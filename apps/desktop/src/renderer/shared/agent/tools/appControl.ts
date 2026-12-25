/**
 * App-control tools: `search_modal`, `quick_switcher`, `command_palette`, `command_execute`, and `ui_state`.
 */
import { getActiveCommands } from "../../actions/activeServices";
import {
  useCommandPaletteStore,
  useLightboxStore,
} from "../../../features/editor";
import { useExportStore } from "../../../features/export";
import {
  useLiveThemePreviewStore,
  useSettingsModalStore,
} from "../../../features/settings";
import { useTaskModalStore } from "../../../features/tasks";
import { useTemplatePickerStore } from "../../../features/templates";
import { useVaultModalStore } from "../../../features/vault";
import { getAppRuntime } from "../../actions/appRuntimeRef";
import { sidedockOfLeaf } from "../../actions/workspaceLeaves";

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
  const store = useCommandPaletteStore.getState();
  if (open) {
    store.openPalette();
  } else {
    store.closePalette();
  }
  return { open: useCommandPaletteStore.getState().open };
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
  const activeView =
    active && sidedockOfLeaf(active) === sidedock
      ? active.viewType
      : (runtime.workspace
          .getAllLeaves()
          .find((leaf) => sidedockOfLeaf(leaf) === sidedock)?.viewType ?? null);
  return {
    open: !sidedock.collapsed,
    width: sidedock.width,
    activeView,
  };
}

export function uiState(): unknown {
  const search = getAppRuntime()?.app.search?.getState();
  const palette = useCommandPaletteStore.getState();
  const settings = useSettingsModalStore.getState();
  const exportDialog = useExportStore.getState();
  const templatePicker = useTemplatePickerStore.getState();
  const taskModal = useTaskModalStore.getState();
  const themePicker = useLiveThemePreviewStore.getState();
  const lightbox = useLightboxStore.getState();
  const vaultModal = useVaultModalStore.getState();
  const focused =
    document.activeElement instanceof HTMLElement &&
    document.activeElement !== document.body
      ? document.activeElement
      : null;

  return {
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
      open: settings.isOpen,
      section: settings.activeSection,
      searchQuery: settings.searchQuery,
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
