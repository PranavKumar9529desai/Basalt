/** Insert-level commands for the Insert ▸ submenu. */
import type { CommandDeclaration } from "@workspace/commands";
import {
  insertCallout,
  insertCodeBlock,
  insertFootnote,
  insertHorizontalRule,
  insertMathBlock,
  insertTable,
} from "@workspace/editor/insert";
import {
  onActiveView,
  editorCommandDeclarations,
  type EditorCommandDef,
} from "./editorCommandContext";

function insertRow(order: number, separatorBefore = false) {
  return { group: "editor", submenu: "insert", order, separatorBefore } as const;
}

const insertCommands: EditorCommandDef[] = [
  {
    id: "editor:insert-footnote",
    name: "Footnote",
    category: "Insert",
    contextMenu: insertRow(1),
    callback: onActiveView(insertFootnote),
  },
  {
    id: "editor:insert-table",
    name: "Table",
    category: "Insert",
    contextMenu: insertRow(2),
    callback: onActiveView(insertTable),
  },
  {
    id: "editor:insert-callout",
    name: "Callout",
    category: "Insert",
    contextMenu: insertRow(3),
    callback: onActiveView(insertCallout),
  },
  {
    id: "editor:insert-horizontal-rule",
    name: "Horizontal rule",
    category: "Insert",
    contextMenu: insertRow(4),
    callback: onActiveView(insertHorizontalRule),
  },
  {
    id: "editor:insert-code-block",
    name: "Code block",
    category: "Insert",
    contextMenu: insertRow(5, true),
    callback: onActiveView(insertCodeBlock),
  },
  {
    id: "editor:insert-math-block",
    name: "Math block",
    category: "Insert",
    contextMenu: insertRow(6),
    callback: onActiveView(insertMathBlock),
  },
];

export function editorInsertCommandDeclarations(): CommandDeclaration[] {
  return editorCommandDeclarations(insertCommands);
}
