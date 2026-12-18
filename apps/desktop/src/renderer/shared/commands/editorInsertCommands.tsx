/** Insert-level commands for the Insert ▸ submenu, derived from the editor's
 *  insert catalogue (ADR-0141): one entry with `menu` metadata is one row. */
import type { CommandDeclaration } from "@workspace/commands";
import { insertMenuEntries, invokeInsert } from "@workspace/editor/insert";
import {
  onActiveView,
  editorCommandDeclarations,
  type EditorCommandDef,
} from "./editorCommandContext";

function insertRow(order: number, separatorBefore = false) {
  return { group: "editor", submenu: "insert", order, separatorBefore } as const;
}

const insertCommands: EditorCommandDef[] = insertMenuEntries().map((entry) => ({
  id: `editor:insert-${entry.id}`,
  name: entry.menu?.label ?? entry.label,
  category: "Insert",
  contextMenu: insertRow(entry.menu!.order, entry.menu!.separatorBefore ?? false),
  callback: onActiveView((view) => invokeInsert(view, entry.id, { kind: "menu" })),
}));

export function editorInsertCommandDeclarations(): CommandDeclaration[] {
  return editorCommandDeclarations(insertCommands);
}
