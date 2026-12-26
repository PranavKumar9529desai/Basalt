/**
 * tableCommands — app-level registrations for rich-table row/column
 * operations, sorting, CSV export, and TBLFM formula evaluation.
 */
import { tablePositionAtCursor } from "@workspace/editor/table-navigation";
import {
  insertRowAbove,
  insertRowBelow,
  deleteRow,
  insertColumnLeft,
  insertColumnRight,
  deleteColumn,
  moveColumn,
  sortRowsByColumn,
  tableToCsv,
  evaluateTableFormulas,
  type MutationResult,
} from "@workspace/editor/tables";
import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands/pure";
import type { ContextMenuState } from "@workspace/editor";
import { getActiveView } from "./editorCommandContext";

function hasTableCursor(): boolean {
  const view = getActiveView();
  return view !== null && tablePositionAtCursor(view.state) !== null;
}

function tableMutate(
  mutate: (raw: string, row: number, col: number) => MutationResult | null,
): () => void {
  return () => {
    const view = getActiveView();
    if (!view) return;
    const pos = tablePositionAtCursor(view.state);
    if (!pos) return;
    const result = mutate(pos.raw, pos.row, pos.col);
    if (!result) return;
    view.dispatch({
      changes: { from: pos.table.from, to: pos.table.to, insert: result.text },
      selection: { anchor: pos.table.from + result.cursor },
    });
  };
}

function evaluateFormulasAtCursor(): void {
  const view = getActiveView();
  if (!view) return;
  const pos = tablePositionAtCursor(view.state);
  if (!pos) return;

  const doc = view.state.doc;
  const tableEndLine = doc.lineAt(pos.table.to).number;
  let commentEnd = pos.table.to;

  // Scan up to 3 lines after the table for an attached <!-- TBLFM: ... --> comment
  for (
    let lineNo = tableEndLine + 1;
    lineNo <= Math.min(doc.lines, tableEndLine + 3);
    lineNo++
  ) {
    const lineText = doc.line(lineNo).text.trim();
    if (lineText.length === 0) continue;
    if (lineText.startsWith("<!--") && lineText.includes("TBLFM:")) {
      commentEnd = doc.line(lineNo).to;
    }
    break;
  }

  if (commentEnd <= pos.table.to) return;

  const slice = doc.sliceString(pos.table.from, commentEnd);
  const result = evaluateTableFormulas(slice);
  if (!result) return;

  view.dispatch({
    changes: { from: pos.table.from, to: commentEnd, insert: result.text },
    selection: { anchor: pos.table.from + result.cursor },
  });
}

function copyTableAsCsvAtCursor(): void {
  const view = getActiveView();
  if (!view) return;
  const pos = tablePositionAtCursor(view.state);
  if (!pos) return;
  const csv = tableToCsv(pos.raw);
  if (csv && typeof navigator !== "undefined" && navigator.clipboard) {
    void navigator.clipboard.writeText(csv);
  }
}

const tableCommands = Object.freeze([
  {
    id: "table:insert-row-above",
    name: "Insert Row Above",
    category: "Table",
    callback: tableMutate(insertRowAbove),
  },
  {
    id: "table:insert-row-below",
    name: "Insert Row Below",
    category: "Table",
    callback: tableMutate(insertRowBelow),
  },
  {
    id: "table:delete-row",
    name: "Delete Row",
    category: "Table",
    callback: tableMutate(deleteRow),
  },
  {
    id: "table:insert-column-left",
    name: "Insert Column Left",
    category: "Table",
    callback: tableMutate(insertColumnLeft),
  },
  {
    id: "table:insert-column-right",
    name: "Insert Column Right",
    category: "Table",
    callback: tableMutate(insertColumnRight),
  },
  {
    id: "table:delete-column",
    name: "Delete Column",
    category: "Table",
    callback: tableMutate(deleteColumn),
  },
  {
    id: "table:move-column-left",
    name: "Move Column Left",
    category: "Table",
    callback: tableMutate((raw, _r, col) => moveColumn(raw, col, -1)),
  },
  {
    id: "table:move-column-right",
    name: "Move Column Right",
    category: "Table",
    callback: tableMutate((raw, _r, col) => moveColumn(raw, col, 1)),
  },
  {
    id: "table:sort-ascending",
    name: "Sort Column Ascending",
    category: "Table",
    callback: tableMutate((raw, _r, col) => sortRowsByColumn(raw, col, true)),
  },
  {
    id: "table:sort-descending",
    name: "Sort Column Descending",
    category: "Table",
    callback: tableMutate((raw, _r, col) => sortRowsByColumn(raw, col, false)),
  },
  {
    id: "table:evaluate-formulas",
    name: "Evaluate Table Formulas",
    category: "Table",
    callback: evaluateFormulasAtCursor,
  },
  {
    id: "table:copy-as-csv",
    name: "Copy Table as CSV",
    category: "Table",
    callback: copyTableAsCsvAtCursor,
  },
]);

export function tableCommandDeclarations(): CommandDeclaration[] {
  return tableCommands.map((cmd, index) =>
    commandDeclaration(cmd.id as CommandDeclaration["id"], {
      name: cmd.name,
      category: cmd.category,
      available: hasTableCursor,
      action: cmd.callback ?? (() => {}),
      contextMenu: {
        group: "editor",
        submenu: "table",
        order: index + 1,
        when: (ctx: ContextMenuState) => ctx.inTable,
      },
    }),
  );
}
