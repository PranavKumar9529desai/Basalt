import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { isNotePath } from "@workspace/utils";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the feature store module only; the feature barrel pulls heavy leaf components into the entry graph
import { useBookmarksStore } from "../../features/bookmarks/store";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import the defining graph module only; the barrel re-exports the graph view that must stay out of the boot graph
import { graphLeafRegistry } from "../../features/graph/lib/graphLeafRegistry";
import { adjacentPane, findLeaf, useTabsStore } from "../../features/tabs";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the feature store module only; the feature barrel pulls heavy leaf components into the entry graph
import { useSearchStore } from "../../features/search/store";
import { useVaultModalStore } from "../../features/vault";
import { createVaultPaletteStep, pickAndSetVault } from "./vaultPaletteStep";
import { resolveActiveTab } from "../actions/activeEditor";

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

const hasRoot = (): boolean => Boolean(useTabsStore.getState().root);
const hasActiveTab = (): boolean => resolveActiveTab() !== null;

export function workspaceCommandDeclarations(): CommandDeclaration[] {
  const declarations: CommandDeclaration[] = [
    commandDeclaration("tabs:toggle-stacked", {
      available: hasRoot,
      action: () => useTabsStore.getState().toggleStackedTabs(),
    }),
    commandDeclaration("tabs:new", {
      available: hasRoot,
      action: () => {
        useTabsStore.getState().newEmptyTab();
      },
    }),
    commandDeclaration("tabs:duplicate", {
      available: hasActiveTab,
      action: () => {
        const tab = resolveActiveTab();
        if (tab) useTabsStore.getState().duplicateTab(tab.id);
      },
    }),
    commandDeclaration("tabs:reopen-closed", {
      available: () => useTabsStore.getState().closedTabs.length > 0,
      action: () => {
        useTabsStore.getState().reopenClosedTab();
      },
    }),
    commandDeclaration("tabs:next", {
      available: () => true,
      action: () => cycleActiveTab(1),
      defaultKeybinding: "Ctrl+Tab",
    }),
    commandDeclaration("tabs:previous", {
      available: () => true,
      action: () => cycleActiveTab(-1),
      defaultKeybinding: "Ctrl+Shift+Tab",
    }),
  ];

  for (let index = 0; index < 8; index += 1) {
    declarations.push(
      commandDeclaration(`tabs:goto-${index + 1}` as CommandDeclaration["id"], {
        available: () => true,
        action: () => activateActiveGroupIndex(index),
        defaultKeybinding: `CmdOrCtrl+${index + 1}`,
      }),
    );
  }
  declarations.push(
    commandDeclaration("tabs:goto-last", {
      available: () => true,
      action: () => activateActiveGroupIndex("last"),
      defaultKeybinding: "CmdOrCtrl+9",
    }),
    commandDeclaration("tabs:close-active", {
      available: hasActiveTab,
      action: () => {
        const tab = resolveActiveTab();
        if (!tab) return;
        if (tab.isPinned) {
          useTabsStore.getState().unpinTab(tab.id);
          return;
        }
        useTabsStore.getState().closeTab(tab.id, { force: true });
      },
      defaultKeybinding: "CmdOrCtrl+W",
    }),
    commandDeclaration("tabs:close-others", {
      available: hasActiveTab,
      action: () => {
        const tab = resolveActiveTab();
        if (tab) useTabsStore.getState().closeOtherTabs(tab.id);
      },
    }),
    commandDeclaration("tabs:close-right", {
      available: hasActiveTab,
      action: () => {
        const tab = resolveActiveTab();
        if (tab) useTabsStore.getState().closeTabsToRight(tab.id);
      },
    }),
    commandDeclaration("tabs:close-all", {
      available: () => {
        const state = useTabsStore.getState();
        const leaf = findLeaf(state.root, state.activePaneId);
        return Boolean(
          leaf?.tabGroup.tabIds.some((id) => {
            const tab = state.tabs[id];
            return tab && !tab.isPinned;
          }),
        );
      },
      action: () => {
        useTabsStore.getState().closeAllTabs();
      },
    }),
    commandDeclaration("tabs:toggle-pin", {
      available: hasActiveTab,
      action: () => {
        const tab = resolveActiveTab();
        if (tab) useTabsStore.getState().togglePinTab(tab.id);
      },
    }),
    commandDeclaration("graph:open", {
      available: () => true,
      action: () => {
        useTabsStore.getState().openView("graph", { title: "Graph" });
      },
      defaultKeybinding: "CmdOrCtrl+G",
    }),
    commandDeclaration("graph:open-local", {
      available: () => activeNotePath() !== null,
      action: () => {
        const path = activeNotePath();
        if (!path) return;
        useTabsStore.getState().openView("graph", {
          title: "Graph",
          viewState: { type: "graph", local: true, localRoot: path },
          mode: "new-tab",
        });
      },
    }),
    commandDeclaration("graph:animate", {
      available: () => graphLeafRegistry.get(resolveActiveTab()?.id) !== undefined,
      action: () => {
        graphLeafRegistry.get(resolveActiveTab()?.id)?.startProgression();
      },
    }),
    commandDeclaration("graph:animate:radial", {
      available: () => graphLeafRegistry.get(resolveActiveTab()?.id) !== undefined,
      action: () => {
        graphLeafRegistry.get(resolveActiveTab()?.id)?.startRadialProgression();
      },
    }),
    commandDeclaration("editor:toggle-view-mode", {
      available: () => resolveActiveTab()?.viewType === "markdown",
      action: () => {
        const tab = resolveActiveTab();
        if (!tab || tab.viewType !== "markdown") return;
        const nextMode = tab.viewMode === "reading" ? "edit" : "reading";
        useTabsStore.getState().setTabViewMode(tab.id, nextMode);
      },
      defaultKeybinding: "CmdOrCtrl+E",
    }),
    commandDeclaration("pane:split-right", {
      available: () => true,
      action: () => {
        useTabsStore.getState().splitActivePane("horizontal");
      },
      defaultKeybinding: "CmdOrCtrl+\\",
    }),
    commandDeclaration("pane:split-down", {
      available: () => true,
      action: () => {
        useTabsStore.getState().splitActivePane("vertical");
      },
      defaultKeybinding: "CmdOrCtrl+Shift+\\",
    }),
    commandDeclaration("pane:close", {
      available: () => true,
      action: () => {
        const { activePaneId } = useTabsStore.getState();
        useTabsStore.getState().closePane(activePaneId);
      },
      defaultKeybinding: "CmdOrCtrl+Alt+W",
    }),
  );

  for (const direction of ["left", "right", "up", "down"] as const) {
    declarations.push(
      commandDeclaration(`pane:focus-${direction}` as CommandDeclaration["id"], {
        available: () => {
          const state = useTabsStore.getState();
          return adjacentPane(state.root, state.activePaneId, direction) !== null;
        },
        action: () => {
          const state = useTabsStore.getState();
          const target = adjacentPane(state.root, state.activePaneId, direction);
          if (target) state.activatePane(target);
        },
      }),
      commandDeclaration(
        `tabs:move-to-pane-${direction}` as CommandDeclaration["id"],
        {
          available: () => {
            const state = useTabsStore.getState();
            return Boolean(
              resolveActiveTab() &&
                adjacentPane(state.root, state.activePaneId, direction),
            );
          },
          action: () => {
            const state = useTabsStore.getState();
            const tab = resolveActiveTab();
            const target = adjacentPane(state.root, state.activePaneId, direction);
            if (!tab || !target) return;
            state.moveTabToPane(tab.id, target);
          },
        },
      ),
    );
  }

  declarations.push(
    commandDeclaration("tabs:navigate-back", {
      available: () => {
        const tab = resolveActiveTab();
        return Boolean(tab && (tab.historyIndex ?? 0) > 0);
      },
      action: () => {
        const tab = resolveActiveTab();
        if (tab) useTabsStore.getState().navigateBack(tab.id);
      },
      defaultBindings: [
        { key: "Alt+ArrowLeft", when: "!editorFocused" },
        { key: "CmdOrCtrl+[", when: "!editorFocused" },
        { key: "CmdOrCtrl+Alt+ArrowLeft" },
      ],
    }),
    commandDeclaration("tabs:navigate-forward", {
      available: () => {
        const tab = resolveActiveTab();
        return Boolean(
          tab && tab.history && (tab.historyIndex ?? 0) < tab.history.length - 1,
        );
      },
      action: () => {
        const tab = resolveActiveTab();
        if (tab) useTabsStore.getState().navigateForward(tab.id);
      },
      defaultBindings: [
        { key: "Alt+ArrowRight", when: "!editorFocused" },
        { key: "CmdOrCtrl+]", when: "!editorFocused" },
        { key: "CmdOrCtrl+Alt+ArrowRight" },
      ],
    }),
    commandDeclaration("kanban:open-as-markdown", {
      available: () => resolveActiveTab()?.viewType === "kanban",
      action: () => {
        const tab = resolveActiveTab();
        if (!tab || tab.viewType !== "kanban") return;
        useTabsStore.getState().openTab({
          path: tab.path,
          title: `${tab.title} (markdown)`,
          viewType: "markdown",
        });
      },
    }),
    commandDeclaration("bookmark:active-file", {
      available: () => Boolean(resolveActiveTab()?.path),
      action: () => {
        const tab = resolveActiveTab();
        if (!tab?.path) return;
        void useBookmarksStore.getState().toggleBookmarkPath(tab.path, "file");
      },
    }),
    commandDeclaration("app:open-recent", {
      available: () => true,
      action: () => {
        useSearchStore.getState().openSwitcher();
      },
    }),
    commandDeclaration("tags:rename", {
      available: () => true,
      action: () => {
        useTabsStore.getState().dockOpenView("right", "tags", { expand: true });
      },
    }),
    commandDeclaration("tags:delete", {
      available: () => true,
      action: () => {
        useTabsStore.getState().dockOpenView("right", "tags", { expand: true });
      },
    }),
    commandDeclaration("vault:file-recovery", {
      available: () => true,
      action: () => {
        const tab = resolveActiveTab();
        useVaultModalStore.getState().openRecovery(tab?.path ?? null);
      },
    }),
    commandDeclaration("vault:pick-and-set", {
      available: () => true,
      action: () => void pickAndSetVault(),
      paletteStep: createVaultPaletteStep,
    }),
    commandDeclaration("workspace:preset-default", {
      available: () => true,
      action: () => {
        useTabsStore.getState().applyLayoutPreset("default");
      },
    }),
    commandDeclaration("workspace:preset-writing", {
      available: () => true,
      action: () => {
        useTabsStore.getState().applyLayoutPreset("writing");
      },
    }),
    commandDeclaration("workspace:preset-review", {
      available: () => true,
      action: () => {
        useTabsStore.getState().applyLayoutPreset("review");
      },
    }),
    commandDeclaration("workspace:preset-split", {
      available: () => true,
      action: () => {
        useTabsStore.getState().applyLayoutPreset("split");
      },
    }),
  );

  return declarations;
}
