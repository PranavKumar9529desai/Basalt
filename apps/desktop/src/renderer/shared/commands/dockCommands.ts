import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { openDockView } from "../actions/workspaceLeaves";

const DOCK_VIEWS = [
  { type: "file-explorer", side: "left" },
  { type: "search", side: "left" },
  { type: "bookmarks", side: "left" },
  { type: "recent-files", side: "left" },
  { type: "backlinks", side: "right" },
  { type: "outgoing-links", side: "right" },
  { type: "tags", side: "right" },
  { type: "assets", side: "right" },
  { type: "daily-calendar", commandSuffix: "calendar", side: "right" },
  { type: "editor-lens", side: "right" },
] as const satisfies ReadonlyArray<{
  type: string;
  commandSuffix?: string;
  side: "left" | "right";
}>;

export function dockCommandDeclarations(): CommandDeclaration[] {
  const declarations: CommandDeclaration[] = [
    commandDeclaration("dock:toggle-left", {
      available: () => true,
      action: () => {
        getAppRuntime()?.workspace.leftSplit.toggle();
      },
      defaultKeybinding: "CmdOrCtrl+B",
      when: "!editorFocused",
      defaultBindings: [{ key: "CmdOrCtrl+Alt+B" }],
    }),
    commandDeclaration("dock:toggle-right", {
      available: () => true,
      action: () => {
        getAppRuntime()?.workspace.rightSplit.toggle();
      },
      defaultKeybinding: "CmdOrCtrl+Alt+R",
    }),
    commandDeclaration("dock:toggle-both", {
      available: () => true,
      action: () => {
        const runtime = getAppRuntime();
        if (!runtime) return;
        const { leftSplit, rightSplit } = runtime.workspace;
        const anyOpen = !leftSplit.collapsed || !rightSplit.collapsed;
        if (anyOpen) {
          leftSplit.collapse();
          rightSplit.collapse();
        } else {
          leftSplit.expand();
          rightSplit.expand();
        }
      },
    }),
  ];

  for (const view of DOCK_VIEWS) {
    const commandType =
      "commandSuffix" in view && view.commandSuffix
        ? view.commandSuffix
        : view.type;
    declarations.push(
      commandDeclaration(
        `dock:open-${commandType}` as CommandDeclaration["id"],
        {
          available: () => true,
          action: () => {
            const runtime = getAppRuntime();
            if (runtime) openDockView(runtime.workspace, view.side, view.type);
          },
        },
      ),
    );
  }

  return declarations;
}
