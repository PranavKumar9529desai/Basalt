import type { IDisposable } from "@workspace/utils/pure";
import {
  commandDeclaration,
  COMMANDS,
  declarationKeybindings,
  InvalidCommandDeclarationsError,
  REQUIRED_DEFAULT_KEYBINDINGS,
  validateCommandDeclarations,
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
import { createBookmarkGroupCommandDeclarations } from "../../features/bookmarks/runtime";
import { createBasesCommandDeclarations } from "../../features/bases/runtime";
import { getHostPresentation } from "../app/hostPresentation";
import { getVaultPresentation } from "../app/vaultPresentation";
import { createCanvasCommandDeclarations } from "../../features/canvas/runtime";
import { createSearchCommandDeclarations } from "../../features/search/runtime";
import { createSettingsCommandDeclarations } from "../../features/settings/runtime";
import { createTaskCommandDeclarations } from "../../features/tasks/runtime";
import { createTemplateCommandDeclarations } from "../../features/templates/runtime";
import { getActiveNote } from "../hooks/useActiveNote";
import { devBenchmarkCommandDeclarations } from "./devBenchmarks";
import { devLensCommandDeclarations } from "./devLens";
import { viewZoomCommandDeclarations } from "./viewZoomCommands";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { shellCommandDeclarations } from "../session/shellCommands";

function lazyTaskDeclarations(): CommandDeclaration[] {
  const invoke = (id: string) => {
    void import("../../features/tasks").then((mod) => {
      const decls = mod.taskCommandDeclarations({
        getModalStore: () => getVaultPresentation().taskModal,
      });
      decls.find((d) => d.id === id)?.action();
    });
  };
  return createTaskCommandDeclarations({
    hasTaskAtCursor: () => getActiveNote()?.path !== undefined,
    toggleDoneInSelection: () => invoke("tasks:toggle"),
    cycleStatusAtCursor: () => invoke("tasks:cycle-status"),
    openCreate: () => getVaultPresentation().taskModal.getState().openCreate(),
    openEditAtCursor: () => invoke("tasks:edit"),
    postponeAtCursor: () => invoke("tasks:postpone"),
  });
}

function lazyTemplateDeclarations(): CommandDeclaration[] {
  const presentation = () => getVaultPresentation().templates;
  return createTemplateCommandDeclarations({
    listTemplateNames: () => presentation().listTemplateNames(),
    getRecentTemplates: () => presentation().recents.getState().recentTemplates,
    openPicker: () => presentation().picker.getState().open(),
    insertTemplate: async (name) => {
      const mod = await import("../../features/templates");
      const decls = mod.templateCommandDeclarations({
        getPresentation: presentation,
      });
      const step = decls[0]?.paletteStep?.();
      const items = (await step?.loadItems?.()) ?? [];
      await items.find((item) => item.id === name)?.onSelect?.();
    },
  });
}

function lazyExportDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("export:note", {
      available: () => Boolean(getActiveNote()?.path),
      action: () => {
        void import("../../features/export").then((mod) => {
          const decls = mod.exportCommandDeclarations({
            getActivePath: () => getActiveNote()?.path ?? null,
            getStore: () => getVaultPresentation().exportStore,
          });
          decls[0]?.action();
        });
      },
      defaultKeybinding: "CmdOrCtrl+Shift+P",
    }),
  ];
}

function lazyBookmarkDeclarations(): CommandDeclaration[] {
  const bookmarks = () => getVaultPresentation().bookmarks;
  return createBookmarkGroupCommandDeclarations(
    {
      load: () => bookmarks().service.load(),
      createGroup: () => bookmarks().service.createGroup(),
      getSnapshot: () => bookmarks().service.getSnapshot(),
      getAllGroupIds: (items) => bookmarks().service.getAllGroupIds(items),
    },
    {
      collapseAllGroups: (groupIds) =>
        bookmarks().collapsed.getState().collapseAllGroups(groupIds),
      expandAllGroups: () =>
        bookmarks().collapsed.getState().expandAllGroups(),
    },
  );
}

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
    ...lazyBookmarkDeclarations(),
    ...createBasesCommandDeclarations(),
    ...createCanvasCommandDeclarations(),
    ...createSearchCommandDeclarations(() => getAppRuntime()?.app.search),
    ...createSettingsCommandDeclarations(() => getHostPresentation()),
    ...onboardingCommandDeclarations(),
    ...lazyExportDeclarations(),
    ...lazyTaskDeclarations(),
    ...lazyTemplateDeclarations(),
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

export function combinedRenderedCommandDeclarations(): CommandDeclaration[] {
  const declarations = firstPartyCommandDeclarations();
  const devActive = import.meta.env.DEV || __VITE_BENCH__;
  return [
    ...declarations,
    ...(devActive
      ? []
      : [
          ...devBenchmarkCommandDeclarations(),
          ...devLensCommandDeclarations(),
        ]),
    ...shellCommandDeclarations(),
  ];
}

export function validateRenderedCommandDeclarations(
  declarations: readonly CommandDeclaration[] =
    combinedRenderedCommandDeclarations(),
) {
  return validateCommandDeclarations({
    manifest: COMMANDS,
    declarations,
    keybindings: declarationKeybindings(declarations),
    requiredDefaults: REQUIRED_DEFAULT_KEYBINDINGS,
  });
}

export function contributeCommands(
  contributions: ContributionHost,
): IDisposable {
  const diagnostics = validateRenderedCommandDeclarations();
  if (diagnostics.length > 0) {
    throw new InvalidCommandDeclarationsError(diagnostics);
  }
  return contributions.apply(featureOwner("app-shell"), {
    commands: firstPartyCommandDeclarations(),
    contextSubmenus: editorContextSubmenus(),
  });
}
