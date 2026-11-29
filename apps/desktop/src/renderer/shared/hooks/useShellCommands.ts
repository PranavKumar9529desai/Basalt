import {
  commandDeclaration,
  COMMANDS,
  type CommandDeclaration,
} from "@workspace/commands";
import { useEffect, useRef } from "react";
import { usePluginBridge } from "./usePluginBridge";
import type { WorkspaceShellState } from "../types/workspaceShellState";
import {
  contributionHost,
  featureOwner,
} from "../services/contributionHostInstance";
import { openPeriodicNoteAt, navigatePeriodicNote } from "./usePeriodicNotes";

export function useShellCommands(ws: WorkspaceShellState) {
  usePluginBridge();
  const handlers = useRef(ws);
  handlers.current = ws;

  useEffect(() => {
    const openToday = () =>
      void openPeriodicNoteAt("daily", new Date(), handlers.current.openNote);

    const declarations: CommandDeclaration[] = [
      commandDeclaration("dailies:open-today", {
        available: () => true,
        action: openToday,
      }),
      commandDeclaration("calendar:open-today", {
        available: () => true,
        action: openToday,
      }),
      commandDeclaration("periodic:open-weekly", {
        available: () => true,
        action: () =>
          void openPeriodicNoteAt("weekly", new Date(), handlers.current.openNote),
      }),
      commandDeclaration("periodic:open-monthly", {
        available: () => true,
        action: () =>
          void openPeriodicNoteAt("monthly", new Date(), handlers.current.openNote),
      }),
      commandDeclaration("periodic:open-quarterly", {
        available: () => true,
        action: () =>
          void openPeriodicNoteAt("quarterly", new Date(), handlers.current.openNote),
      }),
      commandDeclaration("periodic:open-yearly", {
        available: () => true,
        action: () =>
          void openPeriodicNoteAt("yearly", new Date(), handlers.current.openNote),
      }),
      commandDeclaration("periodic:next-note", {
        available: () => true,
        action: () =>
          void navigatePeriodicNote(
            1,
            handlers.current.openNote,
            handlers.current.treeNodes,
          ),
      }),
      commandDeclaration("periodic:prev-note", {
        available: () => true,
        action: () =>
          void navigatePeriodicNote(
            -1,
            handlers.current.openNote,
            handlers.current.treeNodes,
          ),
      }),
      commandDeclaration("app:new-file", {
        available: () => true,
        defaultKeybinding: "CmdOrCtrl+N",
        action: () => handlers.current.controller.createNoteInstant(),
      }),
      commandDeclaration("app:new-canvas", {
        available: () => true,
        action: () => handlers.current.controller.createCanvasInstant(),
      }),
      commandDeclaration("app:new-drawing", {
        available: () => true,
        defaultKeybinding: "CmdOrCtrl+Shift+D",
        action: () => handlers.current.controller.createDrawingInstant(),
      }),
      commandDeclaration("kanban:create-board", {
        available: () => true,
        action: () => handlers.current.controller.createKanbanInstant(),
      }),
      commandDeclaration("calendar:new", {
        available: () => true,
        action: () => handlers.current.controller.createCalendarInstant(),
      }),
      commandDeclaration("app:delete-file", {
        available: () => true,
        action: () => handlers.current.controller.handleDeleteFromCommands(),
      }),
    ];
    const declaredIds = new Set<string>(declarations.map((d) => d.id));
    const registration = contributionHost.apply(featureOwner("shell"), {
      commands: declarations,
      manifest: COMMANDS.filter((entry) => declaredIds.has(entry.id)),
    });
    return () => registration.dispose();
  }, []);
}
