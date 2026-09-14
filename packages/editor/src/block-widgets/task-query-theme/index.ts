import { EditorView } from "@codemirror/view";
import { TASK_CHECKBOX_STYLE } from "../../styling/task-checkbox";

import { coreShell } from "./core-shell";
import { explainSection } from "./explain-section";
import { fileBacklink } from "./file-backlink";
import { limitControls } from "./limit-controls";
import { rowMenu } from "./row-menu";
import { tableLayout } from "./table-layout";
import { taskItem } from "./task-item";
import { toolbarInteractive } from "./toolbar-interactive";

export const TASK_WIDGET_THEME = EditorView.baseTheme({
  ...coreShell,
  ...tableLayout,
  ...taskItem,
  ...TASK_CHECKBOX_STYLE,
  ...fileBacklink,
  ...toolbarInteractive,
  ...limitControls,
  ...explainSection,
  ...rowMenu,
});
