/**
 * App-control tools: `search_modal`, `quick_switcher`, `command_palette`, `command_execute`, and `ui_state`.
 */
import { commandService } from "@workspace/commands";
import {
  useCommandPaletteStore,
  useLightboxStore,
} from "../../../features/editor";
import { useExportStore } from "../../../features/export";
import { useSearchStore } from "../../../features/search";
import {
  useLiveThemePreviewStore,
  useSettingsModalStore,
} from "../../../features/settings";
import { useTabsStore } from "../../../features/tabs";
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
  const store = useSearchStore.getState();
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
      const results = useSearchStore.getState().searchResults;
      const totalRows = results.reduce((acc, f) => acc + f.matches.length, 0);
      const target =
        totalRows > 0
          ? Math.max(0, Math.min(Math.floor(args.selectedIndex), totalRows - 1))
          : 0;
      useSearchStore.setState({ searchSelectedIndex: 0 });
      for (let i = 0; i < target; i++) {
        useSearchStore.getState().searchSelectNext();
      }
    }
    const s = useSearchStore.getState();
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
  const store = useSearchStore.getState();
  if (open) {
    store.openSwitcher();
    const query = args.query ?? "";
    if (query) {
      store.setSwitcherQuery(query);
      await store.runSwitcher(query);
    }
    return { open: true, query: useSearchStore.getState().switcherQuery };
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
  if (!commandService.hasCommand(id)) {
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

function dockSnapshot(
  dock: ReturnType<typeof useTabsStore.getState>["docks"]["left"],
  side: "left" | "right",
) {
  const runtime = getAppRuntime();
  if (runtime) {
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
            .find((leaf) => sidedockOfLeaf(leaf) === sidedock)?.viewType ??
          null);
    return {
      open: !sidedock.collapsed,
      width: sidedock.width,
      activeView,
    };
  }
  const activeTabId = dock?.groups[0]?.activeTabId;
  const activeView =
    activeTabId && dock?.tabs[activeTabId]
      ? dock.tabs[activeTabId].viewType
      : null;
  return {
    open: !(dock?.collapsed ?? true),
    width: dock?.width ?? 0,
    activeView,
  };
}

export function uiState(): unknown {
  const search = useSearchStore.getState();
  const palette = useCommandPaletteStore.getState();
  const settings = useSettingsModalStore.getState();
  const exportDialog = useExportStore.getState();
  const templatePicker = useTemplatePickerStore.getState();
  const taskModal = useTaskModalStore.getState();
  const themePicker = useLiveThemePreviewStore.getState();
  const lightbox = useLightboxStore.getState();
  const vaultModal = useVaultModalStore.getState();
  const docks = useTabsStore.getState().docks;
  const focused =
    document.activeElement instanceof HTMLElement &&
    document.activeElement !== document.body
      ? document.activeElement
      : null;

  return {
    quickSwitcher: {
      open: search.isSwitcherOpen,
      query: search.switcherQuery,
      results: search.switcherResults.length,
      loading: search.isSwitcherLoading,
    },
    searchModal: {
      open: search.isSearchOpen,
      query: search.searchQuery,
      results: search.searchResults.length,
      loading: search.isSearchLoading,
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
      left: dockSnapshot(docks.left, "left"),
      right: dockSnapshot(docks.right, "right"),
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
