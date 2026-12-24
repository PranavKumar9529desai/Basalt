import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands/pure";
import { getAppRuntime } from "../actions/appRuntimeRef";
import {
  adjacentTabs,
  applyWorkspacePreset,
  focusActiveTabHeader,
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
            return Boolean(
              ws?.activeLeaf &&
              adjacentTabs(ws, ws.activeLeaf, direction) !== null,
            );
          },
          action: () => {
            const ws = workspace();
            if (!ws?.activeLeaf) return;
            const target = adjacentTabs(ws, ws.activeLeaf, direction);
            const leaf = target?.getActiveLeaf() ?? target?.leaves[0] ?? null;
            if (leaf) {
              ws.setActiveLeaf(leaf);
              focusActiveTabHeader(leaf);
            }
          },
        },
      ),
      commandDeclaration(
        `tabs:move-to-pane-${direction}` as CommandDeclaration["id"],
        {
          available: () => {
            const ws = workspace();
            return Boolean(
              ws?.activeLeaf &&
              adjacentTabs(ws, ws.activeLeaf, direction) !== null,
            );
          },
          action: () => {
            const ws = workspace();
            if (!ws?.activeLeaf) return;
            const target = adjacentTabs(ws, ws.activeLeaf, direction);
            if (target) ws.moveLeaf(ws.activeLeaf, target);
          },
        },
      ),
    );
  }

  declarations.push(
    commandDeclaration("tabs:navigate-back", {
      available: () => workspace()?.activeLeaf?.canGoBack() ?? false,
      action: () => {
        workspace()?.activeLeaf?.goBack();
      },
      defaultBindings: [
        { key: "Alt+ArrowLeft", when: "!editorFocused" },
        { key: "CmdOrCtrl+[", when: "!editorFocused" },
        { key: "CmdOrCtrl+Alt+ArrowLeft" },
      ],
    }),
    commandDeclaration("tabs:navigate-forward", {
      available: () => workspace()?.activeLeaf?.canGoForward() ?? false,
      action: () => {
        workspace()?.activeLeaf?.goForward();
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
        if (ws) applyWorkspacePreset(ws, "default");
      },
    }),
    commandDeclaration("workspace:preset-writing", {
      available: () => true,
      action: () => {
        const ws = workspace();
        if (ws) applyWorkspacePreset(ws, "writing");
      },
    }),
    commandDeclaration("workspace:preset-review", {
      available: () => true,
      action: () => {
        const ws = workspace();
        if (ws) applyWorkspacePreset(ws, "review");
      },
    }),
    commandDeclaration("workspace:preset-split", {
      available: () => true,
      action: () => {
        const ws = workspace();
        if (ws) applyWorkspacePreset(ws, "split");
      },
    }),
  );

  return declarations;
}
