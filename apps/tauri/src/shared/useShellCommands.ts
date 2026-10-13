import { commandService } from "@workspace/commands";
import { useEffect, useRef } from "react";

import { usePluginBridge } from "./usePluginBridge";
import type { AppContextValue } from "./AppProvider";
import { registerDockCommands } from "./commands/dockCommands";
import { openPeriodicNoteAt, navigatePeriodicNote } from "./usePeriodicNotes";

/**
 * Registers vault-level commands that require runtime context (controller,
 * mutations, note-opening).
 *
 * Registered ONCE on mount with execution-time resolution: the handlers live
 * in a ref kept current every render, so the controller callbacks (recreated
 * each render by design) never re-run the effect — the old dependency list
 * made every Workspace render unregister + re-register all nine commands.
 */
export function useShellCommands(ws: AppContextValue) {
  usePluginBridge();
  const handlers = useRef(ws);
  handlers.current = ws;

  useEffect(() => {
    // Side-dock commands (ADR-043): toggles + per-view open. Registered
    // first so palette/keybinding lookups see them even before the
    // vault-level commands below.
    registerDockCommands();

    /**
     * Daily notes (ADR-029): open today's note, creating it on first use.
     * Shared with the calendar dock — the date filename and template
     * expansion run entirely in TS; Rust only resolves + creates-if-missing.
     */
    const openToday = () =>
      void openPeriodicNoteAt("daily", new Date(), handlers.current.openNote);

    const registrations: Array<[string, () => void]> = [
      ["dailies:open-today", openToday],
      ["calendar:open-today", openToday],
      ["periodic:open-weekly", () => void openPeriodicNoteAt("weekly", new Date(), handlers.current.openNote)],
      ["periodic:open-monthly", () => void openPeriodicNoteAt("monthly", new Date(), handlers.current.openNote)],
      ["periodic:open-quarterly", () => void openPeriodicNoteAt("quarterly", new Date(), handlers.current.openNote)],
      ["periodic:open-yearly", () => void openPeriodicNoteAt("yearly", new Date(), handlers.current.openNote)],
      ["periodic:next-note", () => void navigatePeriodicNote(1, handlers.current.openNote, handlers.current.treeNodes)],
      ["periodic:prev-note", () => void navigatePeriodicNote(-1, handlers.current.openNote, handlers.current.treeNodes)],
      ["app:new-file", () => handlers.current.controller.createNoteInstant()],
      [
        "app:new-canvas",
        () => handlers.current.controller.createCanvasInstant(),
      ],
      [
        "app:new-drawing",
        () => handlers.current.controller.createDrawingInstant(),
      ],
      [
        "kanban:create-board",
        () => handlers.current.controller.createKanbanInstant(),
      ],
      [
        "calendar:new",
        () => handlers.current.controller.createCalendarInstant(),
      ],
      [
        "app:delete-file",
        () => handlers.current.controller.handleDeleteFromCommands(),
      ],
      [
        "vault:pick-and-set",
        () => void handlers.current.mutations.pickAndSetVault(),
      ],
    ];

    for (const [id, handler] of registrations) {
      commandService.registerCommand(id, handler);
    }
    return () => {
      for (const [id] of registrations) {
        commandService.unregister(id);
      }
    };
  }, []);
}
