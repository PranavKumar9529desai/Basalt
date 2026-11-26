/**
 * tabCommands — Cross-feature command registrations (tabs + editor).
 *
 * Architecture: This file registers tab-related commands. It imports from
 * BOTH `features/tabs` and `features/editor`, so it lives in `shared/` —
 * not inside either feature. Features must never import from each other
 * directly. Active-tab resolution is delegated to `shared/activeEditor.ts`
 * (the single cross-feature authority).
 *
 * These commands are registered as a side effect when this module is
 * imported. The import is triggered from `app-shell/` (the composition
 * root), not from within any feature. Registration happens ONCE; handlers
 * resolve the active tab at execution time.
 */
import { commandService } from "@workspace/commands";
import { isNotePath } from "@workspace/utils";
import { useBookmarksStore } from "../../features/bookmarks";
import { useGraphControlsStore } from "../../features/graph";
import {
  adjacentPane,
  findLeaf,
  useTabsStore,
  type PaneDirection,
} from "../../features/tabs";
import { useSearchStore } from "../../features/search";
import { useVaultModalStore } from "../../features/vault";
import { createVaultPaletteStep, pickAndSetVault } from "./vaultPaletteStep";
import { resolveActiveTab } from "../actions/activeEditor";

/** Active pane's tab strip, in display order. */
function activeGroupTabIds(): string[] {
  const state = useTabsStore.getState();
  const leaf = findLeaf(state.root, state.activePaneId);
  return leaf?.tabGroup.tabIds ?? [];
}

function cycleActiveTab(delta: number): void {
  const state = useTabsStore.getState();
  const leaf = findLeaf(state.root, state.activePaneId);
  const tabIds = leaf?.tabGroup.tabIds ?? [];
  if (tabIds.length < 2) return;
  const currentId = leaf?.tabGroup.activeTabId;
  const currentIndex = currentId ? tabIds.indexOf(currentId) : -1;
  const nextIndex = (currentIndex + delta + tabIds.length) % tabIds.length;
  const nextId = tabIds[nextIndex];
  if (nextId) state.activateTab(nextId);
}

function activateActiveGroupIndex(index: number | "last"): void {
  const state = useTabsStore.getState();
  const tabIds = activeGroupTabIds();
  if (tabIds.length === 0) return;
  const tabId =
    index === "last"
      ? tabIds[tabIds.length - 1]
      : tabIds[Math.min(index, tabIds.length - 1)];
  if (tabId) state.activateTab(tabId);
}

function activeNotePath(): string | null {
  const tab = resolveActiveTab();
  if (!tab || tab.viewType !== "markdown" || !isNotePath(tab.path)) return null;
  return tab.path;
}

let registered = false;

/**
 * Registers this module's palette commands. Idempotent; called once from
 * `app-shell/contributions.ts` so importing a barrel never has side effects.
 */
export function registerWorkspaceCommands(): void {
  if (registered) return;
  registered = true;

  commandService.registerCommand(
    "tabs:toggle-stacked",
    () => useTabsStore.getState().toggleStackedTabs(),
    () => Boolean(useTabsStore.getState().root),
  );

  commandService.registerCommand(
    "tabs:new",
    () => {
      useTabsStore.getState().newEmptyTab();
    },
    () => Boolean(useTabsStore.getState().root),
  );

  commandService.registerCommand(
    "tabs:duplicate",
    () => {
      const tab = resolveActiveTab();
      if (tab) useTabsStore.getState().duplicateTab(tab.id);
    },
    () => resolveActiveTab() !== null,
  );

  commandService.registerCommand(
    "tabs:reopen-closed",
    () => {
      useTabsStore.getState().reopenClosedTab();
    },
    () => useTabsStore.getState().closedTabs.length > 0,
  );

  commandService.registerCommand("tabs:next", () => cycleActiveTab(1));
  commandService.registerCommand("tabs:previous", () => cycleActiveTab(-1));
  for (let index = 0; index < 8; index += 1) {
    commandService.registerCommand(`tabs:goto-${index + 1}`, () =>
      activateActiveGroupIndex(index),
    );
  }
  commandService.registerCommand("tabs:goto-last", () =>
    activateActiveGroupIndex("last"),
  );

  commandService.registerCommand(
    "tabs:close-active",
    () => {
      const tab = resolveActiveTab();
      if (!tab) return;
      // A pinned tab is navigation-protected, not close-protected: Mod+W
      // unpins first, and a second press closes (Obsidian parity).
      if (tab.isPinned) {
        useTabsStore.getState().unpinTab(tab.id);
        return;
      }
      useTabsStore.getState().closeTab(tab.id, { force: true });
    },
    () => resolveActiveTab() !== null,
  );

  commandService.registerCommand(
    "tabs:close-others",
    () => {
      const tab = resolveActiveTab();
      if (tab) {
        useTabsStore.getState().closeOtherTabs(tab.id);
      }
    },
    () => resolveActiveTab() !== null,
  );

  commandService.registerCommand(
    "tabs:close-right",
    () => {
      const tab = resolveActiveTab();
      if (tab) {
        useTabsStore.getState().closeTabsToRight(tab.id);
      }
    },
    () => resolveActiveTab() !== null,
  );

  commandService.registerCommand(
    "tabs:close-all",
    () => {
      useTabsStore.getState().closeAllTabs();
    },
    () => {
      const state = useTabsStore.getState();
      const leaf = findLeaf(state.root, state.activePaneId);
      return Boolean(
        leaf?.tabGroup.tabIds.some((id) => {
          const tab = state.tabs[id];
          return tab && !tab.isPinned;
        }),
      );
    },
  );

  commandService.registerCommand(
    "tabs:toggle-pin",
    () => {
      const tab = resolveActiveTab();
      if (tab) {
        useTabsStore.getState().togglePinTab(tab.id);
      }
    },
    () => resolveActiveTab() !== null,
  );

  commandService.registerCommand("graph:open", () => {
    useTabsStore.getState().openView("graph", { title: "Graph" });
  });

  commandService.registerCommand(
    "graph:open-local",
    () => {
      const path = activeNotePath();
      if (!path) return;
      useGraphControlsStore.getState().setLocalRoot(path);
      useGraphControlsStore.getState().setLocal(true);
      useTabsStore.getState().openView("graph", { title: "Graph" });
    },
    () => activeNotePath() !== null,
  );

  commandService.registerCommand(
    "editor:toggle-view-mode",
    () => {
      const tab = resolveActiveTab();
      if (!tab || tab.viewType !== "markdown") {
        return;
      }
      const nextMode = tab.viewMode === "reading" ? "edit" : "reading";
      useTabsStore.getState().setTabViewMode(tab.id, nextMode);
    },
    () => resolveActiveTab()?.viewType === "markdown",
  );

  commandService.registerCommand("pane:split-right", () => {
    useTabsStore.getState().splitActivePane("horizontal");
  });

  commandService.registerCommand("pane:split-down", () => {
    useTabsStore.getState().splitActivePane("vertical");
  });

  commandService.registerCommand("pane:close", () => {
    const { activePaneId } = useTabsStore.getState();
    useTabsStore.getState().closePane(activePaneId);
  });

  const focusDirections: Array<[PaneDirection, string]> = [
    ["left", "pane:focus-left"],
    ["right", "pane:focus-right"],
    ["up", "pane:focus-up"],
    ["down", "pane:focus-down"],
  ];
  for (const [direction, id] of focusDirections) {
    commandService.registerCommand(
      id,
      () => {
        const state = useTabsStore.getState();
        const target = adjacentPane(state.root, state.activePaneId, direction);
        if (target) state.activatePane(target);
      },
      () => {
        const state = useTabsStore.getState();
        return adjacentPane(state.root, state.activePaneId, direction) !== null;
      },
    );
  }

  const moveDirections: Array<[PaneDirection, string]> = [
    ["left", "tabs:move-to-pane-left"],
    ["right", "tabs:move-to-pane-right"],
    ["up", "tabs:move-to-pane-up"],
    ["down", "tabs:move-to-pane-down"],
  ];
  for (const [direction, id] of moveDirections) {
    commandService.registerCommand(
      id,
      () => {
        const state = useTabsStore.getState();
        const tab = resolveActiveTab();
        const target = adjacentPane(state.root, state.activePaneId, direction);
        if (!tab || !target) return;
        state.moveTabToPane(tab.id, target);
      },
      () => {
        const state = useTabsStore.getState();
        return Boolean(
          resolveActiveTab() &&
            adjacentPane(state.root, state.activePaneId, direction),
        );
      },
    );
  }

  commandService.registerCommand(
    "tabs:navigate-back",
    () => {
      const tab = resolveActiveTab();
      if (tab) {
        useTabsStore.getState().navigateBack(tab.id);
      }
    },
    () => {
      const tab = resolveActiveTab();
      return Boolean(tab && (tab.historyIndex ?? 0) > 0);
    },
  );

  commandService.registerCommand(
    "tabs:navigate-forward",
    () => {
      const tab = resolveActiveTab();
      if (tab) {
        useTabsStore.getState().navigateForward(tab.id);
      }
    },
    () => {
      const tab = resolveActiveTab();
      return Boolean(
        tab && tab.history && (tab.historyIndex ?? 0) < tab.history.length - 1,
      );
    },
  );

  commandService.registerCommand(
    "kanban:open-as-markdown",
    () => {
      const tab = resolveActiveTab();
      if (!tab || tab.viewType !== "kanban") return;
      // Reopen the same path with an explicit markdown leaf type, bypassing
      // `classify_entry` content routing (ADR-062) so the board is
      // editable as a plain note.
      useTabsStore.getState().openTab({
        path: tab.path,
        title: `${tab.title} (markdown)`,
        viewType: "markdown",
      });
    },
    () => resolveActiveTab()?.viewType === "kanban",
  );

  commandService.registerCommand(
    "bookmark:active-file",
    () => {
      const tab = resolveActiveTab();
      if (!tab?.path) return;
      void useBookmarksStore.getState().toggleBookmarkPath(tab.path, "file");
    },
    () => Boolean(resolveActiveTab()?.path),
  );

  // Opens the quick switcher with an empty query — QuickSwitcher prioritizes
  // the recents LRU (getRecentPaths) while the query is empty.
  commandService.registerCommand("app:open-recent", () => {
    useSearchStore.getState().openSwitcher();
  });

  commandService.registerCommand("tags:rename", () => {
    useTabsStore.getState().dockOpenView("right", "tags", { expand: true });
  });

  commandService.registerCommand("tags:delete", () => {
    useTabsStore.getState().dockOpenView("right", "tags", { expand: true });
  });

  commandService.registerCommand("vault:file-recovery", () => {
    const tab = resolveActiveTab();
    useVaultModalStore.getState().openRecovery(tab?.path ?? null);
  });

  commandService.registerCommand("vault:pick-and-set", () => void pickAndSetVault());
  commandService.registerStepProvider("vault:pick-and-set", createVaultPaletteStep);

  commandService.registerCommand("workspace:preset-default", () => {
    useTabsStore.getState().applyLayoutPreset("default");
  });

  commandService.registerCommand("workspace:preset-writing", () => {
    useTabsStore.getState().applyLayoutPreset("writing");
  });

  commandService.registerCommand("workspace:preset-review", () => {
    useTabsStore.getState().applyLayoutPreset("review");
  });

  commandService.registerCommand("workspace:preset-split", () => {
    useTabsStore.getState().applyLayoutPreset("split");
  });
}
