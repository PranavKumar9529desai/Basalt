import type { IDisposable } from "@workspace/utils";
import {
  commandService,
  COMMANDS,
  declareCommands,
  type CommandDeclaration,
} from "@workspace/commands";
import { commandDeclarationServices } from "@workspace/keybindings";
import { workspaceCommandDeclarations } from "./workspaceCommands";
import { vaultFileCommandDeclarations } from "./vaultFileCommands";
import { vaultAdvancedCommandDeclarations } from "./vaultAdvancedCommands";
import { bookmarksCommandDeclarations } from "./bookmarkCommands";
import { dockCommandDeclarations } from "./dockCommands";
import { editorCommandDeclarationsAll } from "./editorCommands";
import { tableCommandDeclarations } from "./tableCommands";
import { editorContextSubmenus } from "./editorMenuLayout";
import { onboardingCommandDeclarations } from "./onboardingCommands";
import { bookmarkGroupCommandDeclarations } from "../../features/bookmarks";
import { basesCommandDeclarations } from "../../features/bases";
import { canvasCommandDeclarations } from "../../features/canvas";
import { searchCommandDeclarations } from "../../features/search";
import { settingsCommandDeclarations } from "../../features/settings";
import { taskCommandDeclarations } from "../../features/tasks";
import { templateCommandDeclarations } from "../../features/templates";
import { exportCommandDeclarations } from "../../features/export";
import { devBenchmarkCommandDeclarations } from "./devBenchmarks";
import { devLensCommandDeclarations } from "./devLens";

export function firstPartyCommandDeclarations(): CommandDeclaration[] {
  const declarations: CommandDeclaration[] = [
    ...workspaceCommandDeclarations(),
    ...vaultFileCommandDeclarations(),
    ...vaultAdvancedCommandDeclarations(),
    ...bookmarksCommandDeclarations(),
    ...dockCommandDeclarations(),
    ...editorCommandDeclarationsAll(),
    ...tableCommandDeclarations(),
    ...bookmarkGroupCommandDeclarations(),
    ...basesCommandDeclarations(),
    ...canvasCommandDeclarations(),
    ...searchCommandDeclarations(),
    ...settingsCommandDeclarations(),
    ...onboardingCommandDeclarations(),
    ...exportCommandDeclarations(),
    ...taskCommandDeclarations(),
    ...templateCommandDeclarations(),
  ];
  if (import.meta.env.DEV || __VITE_BENCH__) {
    declarations.push(
      ...devBenchmarkCommandDeclarations(),
      ...devLensCommandDeclarations(),
    );
  }
  return declarations;
}

const RUNTIME_OWNED_COMMAND_IDS: ReadonlySet<string> = new Set([
  "command-palette:open",
  "modal:close",
  "graph:animate",
  "graph:animate:radial",
  "dailies:open-today",
  "calendar:open-today",
  "periodic:open-weekly",
  "periodic:open-monthly",
  "periodic:open-quarterly",
  "periodic:open-yearly",
  "periodic:next-note",
  "periodic:prev-note",
  "app:new-file",
  "app:new-canvas",
  "app:new-drawing",
  "kanban:create-board",
  "calendar:new",
  "app:delete-file",
]);

export function contributeCommands(): IDisposable {
  const declarations = firstPartyCommandDeclarations();
  const devCommands = import.meta.env.DEV || __VITE_BENCH__;
  const commandRegistrations = declareCommands(
    declarations,
    commandDeclarationServices,
    {
      manifest: COMMANDS.filter(
        (entry) =>
          !RUNTIME_OWNED_COMMAND_IDS.has(entry.id) &&
          (devCommands || !entry.id.startsWith("dev:")),
      ),
    },
  );
  const submenuRegistrations = editorContextSubmenus().map((submenu) =>
    commandService.registerContextSubmenu(submenu),
  );
  return {
    dispose: () => {
      commandRegistrations.dispose();
      for (const submenu of submenuRegistrations) submenu.dispose();
    },
  };
}
