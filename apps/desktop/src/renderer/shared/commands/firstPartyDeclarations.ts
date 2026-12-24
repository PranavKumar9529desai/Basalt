import type { IDisposable } from "@workspace/utils/pure";
import {
  commandDeclaration,
  COMMANDS,
  type CommandDeclaration,
} from "@workspace/commands/pure";
import {
  contributionHost,
  featureOwner,
} from "../services/contributionHostInstance";
import { workspaceCommandDeclarations } from "./workspaceCommands";
import { vaultFileCommandDeclarations } from "./vaultFileCommands";
import { vaultAdvancedCommandDeclarations } from "./vaultAdvancedCommands";
import { bookmarksCommandDeclarations } from "./bookmarkCommands";
import { dockCommandDeclarations } from "./dockCommands";
import { editorCommandDeclarationsAll } from "./editorCommands";
import { tableCommandDeclarations } from "./tableCommands";
import { editorContextSubmenus } from "./editorMenuLayout";
import { onboardingCommandDeclarations } from "./onboardingCommands";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the leaf commands module only; the feature barrel pulls the heavy leaf view into the entry graph
import { bookmarkGroupCommandDeclarations } from "../../features/bookmarks/lib/commands";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the leaf commands module only; the feature barrel pulls the heavy leaf view into the entry graph
import { basesCommandDeclarations } from "../../features/bases/lib/commands";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): the palette store only; the feature barrel pulls the heavy editor graph into the entry chunk
import { useCommandPaletteStore } from "../../features/editor/store/commandPaletteStore";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the leaf commands module only; the feature barrel pulls the heavy leaf view into the entry graph
import { canvasCommandDeclarations } from "../../features/canvas/lib/commands";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the leaf commands module only; the feature barrel pulls the heavy leaf view into the entry graph
import { searchCommandDeclarations } from "../../features/search/lib/commands";
import { settingsCommandDeclarations } from "../../features/settings";
import { taskCommandDeclarations } from "../../features/tasks";
import { templateCommandDeclarations } from "../../features/templates";
import { exportCommandDeclarations } from "../../features/export";
import { devBenchmarkCommandDeclarations } from "./devBenchmarks";
import { devLensCommandDeclarations } from "./devLens";
import { viewZoomCommandDeclarations } from "./viewZoomCommands";

export function firstPartyCommandDeclarations(): CommandDeclaration[] {
  const declarations: CommandDeclaration[] = [
    commandDeclaration("command-palette:open", {
      available: () => true,
      defaultKeybinding: "CmdOrCtrl+P",
      action: (commandId) =>
        useCommandPaletteStore
          .getState()
          .openPalette(typeof commandId === "string" ? commandId : undefined),
    }),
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
    ...viewZoomCommandDeclarations(),
  ];
  if (import.meta.env.DEV || __VITE_BENCH__) {
    declarations.push(
      ...devBenchmarkCommandDeclarations(),
      ...devLensCommandDeclarations(),
    );
  }
  return declarations;
}

export function contributeCommands(): IDisposable {
  const declarations = firstPartyCommandDeclarations();
  const declaredIds = new Set<string>(
    declarations.map((declaration) => declaration.id),
  );
  return contributionHost.apply(featureOwner("app-shell"), {
    commands: declarations,
    contextSubmenus: editorContextSubmenus(),
    manifest: COMMANDS.filter((entry) => declaredIds.has(entry.id)),
  });
}
