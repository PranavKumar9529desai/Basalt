import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands/pure";
import { isNotePath } from "@workspace/utils/pure";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the bookmark service module only; the feature barrel pulls heavy leaf components into the entry graph
import { toggleBookmarkPath } from "../../features/bookmarks/lib/bookmarkService";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import the defining graph module only; the barrel re-exports the graph view that must stay out of the boot graph
import { graphLeafRegistry } from "../../features/graph/lib/graphLeafRegistry";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the feature store module only; the feature barrel pulls heavy leaf components into the entry graph
import { useSearchStore } from "../../features/search/store";
import { useVaultModalStore } from "../../features/vault";
import { createVaultPaletteStep } from "./vaultPaletteStep";
import { pickAndSetVault } from "../session/vaultSession";
import { resolveActiveTab } from "../actions/activeEditor";
import { workspaceLayoutDeclarations } from "./workspaceLayoutCommands";
import { getAppRuntime } from "../actions/appRuntimeRef";
import {
  activateLeafIndex,
  cycleActiveLeaf,
  leafPath,
  leafTitle,
  openDockView,
  tabsOfLeaf,
} from "../actions/workspaceLeaves";
import { hasClosedLeaf, reopenClosedLeaf } from "../actions/closedLeaves";

function workspace() {
  return getAppRuntime()?.workspace ?? null;
}

function cycleActiveTab(delta: number): void {
  const ws = workspace();
  if (ws) cycleActiveLeaf(ws, delta);
}

function activateActiveGroupIndex(index: number | "last"): void {
  const ws = workspace();
  if (ws) activateLeafIndex(ws, index);
}

function activeNotePath(): string | null {
  const tab = resolveActiveTab();
  if (!tab || tab.viewType !== "markdown" || !isNotePath(tab.path)) return null;
  return tab.path;
}

const hasRoot = (): boolean => workspace() !== null;
const hasActiveTab = (): boolean => workspace()?.activeLeaf != null;

export function workspaceCommandDeclarations(): CommandDeclaration[] {
  const declarations: CommandDeclaration[] = [
    commandDeclaration("tabs:toggle-stacked", {
      available: hasRoot,
      action: () => {
        const ws = workspace();
        const pane = ws?.activeLeaf ? tabsOfLeaf(ws.activeLeaf) : null;
        if (ws && pane) pane.setStacked(!pane.stacked);
      },
    }),
    commandDeclaration("tabs:new", {
      available: hasRoot,
      action: () => {
        workspace()?.getLeaf({ viewType: "empty", newTab: true });
      },
    }),
    commandDeclaration("tabs:duplicate", {
      available: hasActiveTab,
      action: () => {
        const ws = workspace();
        const active = ws?.activeLeaf ?? null;
        if (ws && active) {
          const clone = ws.getLeaf({
            viewType: active.viewType,
            state: { ...active.state },
            newTab: true,
          });
          clone.setTitle(leafTitle(active));
        }
      },
    }),
    commandDeclaration("tabs:reopen-closed", {
      available: () => {
        const ws = workspace();
        return ws ? hasClosedLeaf(ws) : false;
      },
      action: () => {
        const ws = workspace();
        if (ws) reopenClosedLeaf(ws);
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
        // Mod+W semantics: unpin a pinned leaf before closing it.
        workspace()?.closeActiveOrUnpin();
      },
      defaultKeybinding: "CmdOrCtrl+W",
    }),
    commandDeclaration("tabs:close-others", {
      available: hasActiveTab,
      action: () => {
        const ws = workspace();
        const active = ws?.activeLeaf ?? null;
        if (!ws || !active) return;
        const pane = tabsOfLeaf(active);
        if (!pane) return;
        for (const leaf of pane.leaves.filter(
          (candidate) => candidate !== active && !candidate.pinned,
        )) {
          ws.closeLeaf(leaf);
        }
      },
    }),
    commandDeclaration("tabs:close-right", {
      available: hasActiveTab,
      action: () => {
        const ws = workspace();
        const active = ws?.activeLeaf ?? null;
        if (!ws || !active) return;
        const pane = tabsOfLeaf(active);
        if (!pane) return;
        const index = pane.leaves.indexOf(active);
        for (const leaf of [...pane.leaves].slice(index + 1)) {
          if (!leaf.pinned) ws.closeLeaf(leaf);
        }
      },
    }),
    commandDeclaration("tabs:close-all", {
      available: () => {
        const ws = workspace();
        if (!ws) return false;
        const pane = ws.activeLeaf ? tabsOfLeaf(ws.activeLeaf) : null;
        return Boolean(pane?.leaves.some((leaf) => !leaf.pinned));
      },
      action: () => {
        const ws = workspace();
        if (!ws) return;
        const pane = ws.activeLeaf ? tabsOfLeaf(ws.activeLeaf) : null;
        if (!pane) return;
        for (const leaf of pane.leaves.filter(
          (candidate) => !candidate.pinned,
        )) {
          ws.closeLeaf(leaf);
        }
      },
    }),
    commandDeclaration("tabs:toggle-pin", {
      available: hasActiveTab,
      action: () => {
        workspace()?.activeLeaf?.togglePinned();
      },
    }),
    commandDeclaration("graph:open", {
      available: () => true,
      action: () => {
        workspace()?.getLeaf({
          viewType: "graph",
          state: { title: "Graph" },
          newTab: true,
        });
      },
      defaultKeybinding: "CmdOrCtrl+G",
    }),
    commandDeclaration("graph:open-local", {
      available: () => activeNotePath() !== null,
      action: () => {
        const path = activeNotePath();
        if (!path) return;
        workspace()?.getLeaf({
          viewType: "graph",
          state: {
            title: "Graph",
            viewState: { type: "graph", local: true, localRoot: path },
          },
          newTab: true,
        });
      },
    }),
    commandDeclaration("graph:animate", {
      available: () =>
        graphLeafRegistry.get(resolveActiveTab()?.id) !== undefined,
      action: () => {
        graphLeafRegistry.get(resolveActiveTab()?.id)?.startProgression();
      },
    }),
    commandDeclaration("graph:animate:radial", {
      available: () =>
        graphLeafRegistry.get(resolveActiveTab()?.id) !== undefined,
      action: () => {
        graphLeafRegistry.get(resolveActiveTab()?.id)?.startRadialProgression();
      },
    }),
    commandDeclaration("editor:toggle-view-mode", {
      available: () => resolveActiveTab()?.viewType === "markdown",
      action: () => {
        const ws = workspace();
        const active = ws?.activeLeaf ?? null;
        if (!ws || !active || active.viewType !== "markdown") return;
        const nextMode =
          active.state.viewMode === "reading" ? "edit" : "reading";
        active.setViewState(
          { state: { ...active.state, viewMode: nextMode } },
          { pushHistory: false },
        );
      },
      defaultKeybinding: "CmdOrCtrl+E",
    }),
    commandDeclaration("pane:split-right", {
      available: () => true,
      action: () => {
        workspace()?.getLeaf({
          viewType: "empty",
          split: true,
          direction: "horizontal",
        });
      },
      defaultKeybinding: "CmdOrCtrl+\\",
    }),
    commandDeclaration("pane:split-down", {
      available: () => true,
      action: () => {
        workspace()?.getLeaf({
          viewType: "empty",
          split: true,
          direction: "vertical",
        });
      },
      defaultKeybinding: "CmdOrCtrl+Shift+\\",
    }),
    commandDeclaration("pane:close", {
      available: () => true,
      action: () => {
        const ws = workspace();
        const active = ws?.activeLeaf ?? null;
        const pane = active ? tabsOfLeaf(active) : null;
        if (!ws || !pane) return;
        for (const leaf of pane.leaves.slice()) ws.closeLeaf(leaf);
      },
      defaultKeybinding: "CmdOrCtrl+Alt+W",
    }),
  );

  declarations.push(
    commandDeclaration("kanban:open-as-markdown", {
      available: () => resolveActiveTab()?.viewType === "kanban",
      action: () => {
        const ws = workspace();
        const active = ws?.activeLeaf ?? null;
        if (!ws || !active || active.viewType !== "kanban") return;
        ws.getLeaf({
          viewType: "markdown",
          state: {
            path: leafPath(active),
            title: `${leafTitle(active)} (markdown)`,
          },
          newTab: true,
        });
      },
    }),
    commandDeclaration("bookmark:active-file", {
      available: () => Boolean(resolveActiveTab()?.path),
      action: () => {
        const tab = resolveActiveTab();
        if (!tab?.path) return;
        void toggleBookmarkPath(tab.path, "file");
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
        const ws = workspace();
        if (ws) openDockView(ws, "right", "tags");
      },
    }),
    commandDeclaration("tags:delete", {
      available: () => true,
      action: () => {
        const ws = workspace();
        if (ws) openDockView(ws, "right", "tags");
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
  );
  declarations.push(...workspaceLayoutDeclarations());

  return declarations;
}
