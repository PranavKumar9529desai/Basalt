import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { adjacentPane, useTabsStore } from "../../features/tabs";
import { resolveActiveTab } from "../actions/activeEditor";
import { getAppRuntime } from "../actions/appRuntimeRef";
import {
  adjacentTabs,
  applyWorkspacePreset,
  leafPath,
  leafTitle,
} from "../actions/workspaceLeaves";

function workspace() {
  return getAppRuntime()?.workspace ?? null;
}

export function workspaceLayoutDeclarations(): CommandDeclaration[] {
  const declarations: CommandDeclaration[] = [];
  for (const direction of ["left", "right", "up", "down"] as const) {
    declarations.push(
      commandDeclaration(
        `pane:focus-${direction}` as CommandDeclaration["id"],
        {
          available: () => {
            const ws = workspace();
            if (ws?.activeLeaf) {
              return adjacentTabs(ws, ws.activeLeaf, direction) !== null;
            }
            const state = useTabsStore.getState();
            return (
              adjacentPane(state.root, state.activePaneId, direction) !== null
            );
          },
          action: () => {
            const ws = workspace();
            if (ws?.activeLeaf) {
              const target = adjacentTabs(ws, ws.activeLeaf, direction);
              const leaf = target?.getActiveLeaf() ?? target?.leaves[0] ?? null;
              if (leaf) ws.setActiveLeaf(leaf);
              return;
            }
            const state = useTabsStore.getState();
            const target = adjacentPane(
              state.root,
              state.activePaneId,
              direction,
            );
            if (target) state.activatePane(target);
          },
        },
      ),
      commandDeclaration(
        `tabs:move-to-pane-${direction}` as CommandDeclaration["id"],
        {
          available: () => {
            const ws = workspace();
            if (ws?.activeLeaf) {
              return adjacentTabs(ws, ws.activeLeaf, direction) !== null;
            }
            const state = useTabsStore.getState();
            return Boolean(
              resolveActiveTab() &&
              adjacentPane(state.root, state.activePaneId, direction),
            );
          },
          action: () => {
            const ws = workspace();
            if (ws?.activeLeaf) {
              const target = adjacentTabs(ws, ws.activeLeaf, direction);
              if (target) ws.moveLeaf(ws.activeLeaf, target);
              return;
            }
            const state = useTabsStore.getState();
            const tab = resolveActiveTab();
            const target = adjacentPane(
              state.root,
              state.activePaneId,
              direction,
            );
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
        const ws = workspace();
        if (ws?.activeLeaf) return ws.activeLeaf.history.canGoBack();
        const tab = resolveActiveTab();
        return Boolean(tab && (tab.historyIndex ?? 0) > 0);
      },
      action: () => {
        const ws = workspace();
        const active = ws?.activeLeaf ?? null;
        if (ws && active && active.history.canGoBack()) {
          const entry = active.history.back();
          if (entry) {
            active.setViewState(
              {
                state: {
                  ...active.state,
                  ...entry,
                  historyIndex: active.history.index,
                },
              },
              { pushHistory: false },
            );
            const path = leafPath(active);
            if (path) active.setTitle(leafTitle(active));
          }
          return;
        }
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
        const ws = workspace();
        if (ws?.activeLeaf) return ws.activeLeaf.history.canGoForward();
        const tab = resolveActiveTab();
        return Boolean(
          tab &&
          tab.history &&
          (tab.historyIndex ?? 0) < tab.history.length - 1,
        );
      },
      action: () => {
        const ws = workspace();
        const active = ws?.activeLeaf ?? null;
        if (ws && active && active.history.canGoForward()) {
          const entry = active.history.forward();
          if (entry) {
            active.setViewState(
              {
                state: {
                  ...active.state,
                  ...entry,
                  historyIndex: active.history.index,
                },
              },
              { pushHistory: false },
            );
          }
          return;
        }
        const tab = resolveActiveTab();
        if (tab) useTabsStore.getState().navigateForward(tab.id);
      },
      defaultBindings: [
        { key: "Alt+ArrowRight", when: "!editorFocused" },
        { key: "CmdOrCtrl+]", when: "!editorFocused" },
        { key: "CmdOrCtrl+Alt+ArrowRight" },
      ],
    }),
    commandDeclaration("workspace:preset-default", {
      available: () => true,
      action: () => {
        const ws = workspace();
        if (ws) {
          applyWorkspacePreset(ws, "default");
          return;
        }
        useTabsStore.getState().applyLayoutPreset("default");
      },
    }),
    commandDeclaration("workspace:preset-writing", {
      available: () => true,
      action: () => {
        const ws = workspace();
        if (ws) {
          applyWorkspacePreset(ws, "writing");
          return;
        }
        useTabsStore.getState().applyLayoutPreset("writing");
      },
    }),
    commandDeclaration("workspace:preset-review", {
      available: () => true,
      action: () => {
        const ws = workspace();
        if (ws) {
          applyWorkspacePreset(ws, "review");
          return;
        }
        useTabsStore.getState().applyLayoutPreset("review");
      },
    }),
    commandDeclaration("workspace:preset-split", {
      available: () => true,
      action: () => {
        const ws = workspace();
        if (ws) {
          applyWorkspacePreset(ws, "split");
          return;
        }
        useTabsStore.getState().applyLayoutPreset("split");
      },
    }),
  );

  return declarations;
}
