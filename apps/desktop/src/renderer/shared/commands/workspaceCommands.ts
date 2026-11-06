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
import { useBookmarksStore } from "../../features/bookmarks";
import { useTabsStore } from "../../features/tabs";
import { useSearchStore } from "../../features/search";
import { useVaultModalStore } from "../../features/vault";
import { createVaultPaletteStep, pickAndSetVault } from "./vaultPaletteStep";
import { resolveActiveTab } from "../actions/activeEditor";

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
    "tabs:close-active",
    () => {
      const tab = resolveActiveTab();
      if (tab) {
        useTabsStore.getState().closeTab(tab.id, { force: true });
      }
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
      // `classify_entry` content routing (ADR-082) so the board is
      // editable as a plain note.
      useTabsStore.getState().openInPreview({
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

  commandService.registerCommand("vault:switch", () => {
    useVaultModalStore.getState().openSwitcher();
  });
  commandService.registerStepProvider("vault:switch", createVaultPaletteStep);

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
