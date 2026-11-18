/** Insert-level commands for the Insert ▸ submenu. */
import {
  IconBlockquote,
  IconCode,
  IconMath,
  IconMinus,
  IconNote,
  IconTable,
} from "@tabler/icons-react";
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
  registerEditorCommands,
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
    icon: <IconNote size={16} />,
    contextMenu: insertRow(1),
    callback: onActiveView(insertFootnote),
  },
  {
    id: "editor:insert-table",
    name: "Table",
    category: "Insert",
    icon: <IconTable size={16} />,
    contextMenu: insertRow(2),
    callback: onActiveView(insertTable),
  },
  {
    id: "editor:insert-callout",
    name: "Callout",
    category: "Insert",
    icon: <IconBlockquote size={16} />,
    contextMenu: insertRow(3),
    callback: onActiveView(insertCallout),
  },
  {
    id: "editor:insert-horizontal-rule",
    name: "Horizontal rule",
    category: "Insert",
    icon: <IconMinus size={16} />,
    contextMenu: insertRow(4),
    callback: onActiveView(insertHorizontalRule),
  },
  {
    id: "editor:insert-code-block",
    name: "Code block",
    category: "Insert",
    icon: <IconCode size={16} />,
    contextMenu: insertRow(5, true),
    callback: onActiveView(insertCodeBlock),
  },
  {
    id: "editor:insert-math-block",
    name: "Math block",
    category: "Insert",
    icon: <IconMath size={16} />,
    contextMenu: insertRow(6),
    callback: onActiveView(insertMathBlock),
  },
];

export function registerEditorInsertCommands(): void {
  registerEditorCommands(insertCommands);
}
