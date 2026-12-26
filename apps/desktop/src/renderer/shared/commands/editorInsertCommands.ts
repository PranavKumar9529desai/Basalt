/** Insert-level commands for the Insert ▸ submenu, derived from the editor's
 *  insert catalogue (ADR-0141): one entry with `menu` metadata is one row, and
 *  an entry with a prompt opens its picker in a nested flyout. */
import type {
  CommandContextMenuConfig,
  CommandDeclaration,
} from "@workspace/commands/pure";
import {
  insertMenuEntries,
  invokeInsert,
  type InsertEntry,
} from "@workspace/editor/insert";
import {
  onActiveView,
  editorCommandDeclarations,
  type EditorCommandDef,
} from "./editorCommandContext";

function insertRow(entry: InsertEntry): CommandContextMenuConfig {
  const menu = entry.menu!;
  return {
    group: "editor",
    submenu: "insert",
    order: menu.order,
    separatorBefore: menu.separatorBefore ?? false,
    ...(entry.prompt
      ? {
          picker: {
            kind: "grid",
            columns: entry.prompt.gridColumns ?? 1,
            ...(entry.prompt.defaultValue
              ? { value: entry.prompt.defaultValue }
              : {}),
            options: entry.prompt.options,
          },
        }
      : {}),
  };
}

export function editorInsertCommandDeclarations(): CommandDeclaration[] {
  const insertCommands: EditorCommandDef[] = insertMenuEntries().map((entry) => ({
    id: `editor:insert-${entry.id}`,
    name: entry.menu?.label ?? entry.label,
    category: "Insert",
    contextMenu: insertRow(entry),
    callback: onActiveView((view, ...args) =>
      invokeInsert(
        view,
        entry.id,
        { kind: "menu" },
        typeof args[0] === "string" ? args[0] : undefined,
      ),
    ),
  }));
  return editorCommandDeclarations(insertCommands);
}
