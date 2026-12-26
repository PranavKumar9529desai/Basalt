import type { IDisposable } from "@workspace/utils/pure";
import {
  commandDeclaration,
  COMMANDS,
  type CommandDeclaration,
} from "@workspace/commands/pure";
import type { ContributionHost } from "../services/ContributionHost";
import { featureOwner } from "../services/contributionHostInstance";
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
import { getHostPresentation } from "../app/hostPresentation";
import { getVaultPresentation } from "../app/vaultPresentation";
import { canvasCommandDeclarations } from "../../features/canvas";
import { searchCommandDeclarations } from "../../features/search";
import { settingsCommandDeclarations } from "../../features/settings";
import { taskCommandDeclarations } from "../../features/tasks";
import { templateCommandDeclarations } from "../../features/templates";
import { exportCommandDeclarations } from "../../features/export";
import { devBenchmarkCommandDeclarations } from "./devBenchmarks";
import { devLensCommandDeclarations } from "./devLens";
import { viewZoomCommandDeclarations } from "./viewZoomCommands";
import { getAppRuntime } from "../actions/appRuntimeRef";

export function firstPartyCommandDeclarations(): CommandDeclaration[] {
  const declarations: CommandDeclaration[] = [
    commandDeclaration("command-palette:open", {
      available: () => true,
      defaultKeybinding: "CmdOrCtrl+P",
      action: (commandId) =>
        getHostPresentation()
          .commandPalette.getState()
          .openPalette(typeof commandId === "string" ? commandId : undefined),
    }),
    ...workspaceCommandDeclarations(),
    ...vaultFileCommandDeclarations(),
    ...vaultAdvancedCommandDeclarations(),
    ...bookmarksCommandDeclarations(),
    ...dockCommandDeclarations(),
    ...editorCommandDeclarationsAll(),
    ...tableCommandDeclarations(),
    ...bookmarkGroupCommandDeclarations(() => getVaultPresentation().bookmarks),
    ...basesCommandDeclarations(),
    ...canvasCommandDeclarations(),
    ...searchCommandDeclarations(() => getAppRuntime()?.app.search),
    ...settingsCommandDeclarations(() => getHostPresentation()),
    ...onboardingCommandDeclarations(),
    ...exportCommandDeclarations({
      getStore: () => getVaultPresentation().exportStore,
    }),
    ...taskCommandDeclarations({
      getModalStore: () => getVaultPresentation().taskModal,
    }),
    ...templateCommandDeclarations({
      getPresentation: () => getVaultPresentation().templates,
    }),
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

export function contributeCommands(
  contributions: ContributionHost,
): IDisposable {
  const declarations = firstPartyCommandDeclarations();
  const declaredIds = new Set<string>(
    declarations.map((declaration) => declaration.id),
  );
  return contributions.apply(featureOwner("app-shell"), {
    commands: declarations,
    contextSubmenus: editorContextSubmenus(),
    manifest: COMMANDS.filter((entry) => declaredIds.has(entry.id)),
  });
}
