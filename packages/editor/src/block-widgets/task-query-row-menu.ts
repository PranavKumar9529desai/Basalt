/**
 * Per-row action menu for interactive ```tasks surfaces — a native `<details>`
 * (no React/Radix): summary is the ⋯ trigger, the body holds the actions.
 * Actions carry `data-tq-menu`; `bindTaskQueryInteractions()` dispatches
 * them. Static surfaces (reading/search/PDF) render no menu at all.
 */
import { escapeHtml } from "../lib/escape";
import type { TaskRowView } from "./task-query-model";

const ITEM = (
  action: "toggle" | "edit" | "open",
  label: string,
  row: TaskRowView,
) =>
  `<button type="button" class="cm-task-row-menu-item" data-tq-menu="${action}" data-path="${escapeHtml(row.path)}" data-line="${escapeHtml(row.line)}">${label}</button>`;

export function renderTaskRowMenu(row: TaskRowView): string {
  const open = row.link ? ITEM("open", "Open note", row) : "";
  return `<details class="cm-task-row-menu" data-path="${escapeHtml(row.path)}" data-line="${escapeHtml(row.line)}"><summary aria-label="Task actions" title="Task actions">⋯</summary><div class="cm-task-row-menu-body">${ITEM("toggle", "Toggle task", row)}${ITEM("edit", "Edit…", row)}${open}</div></details>`;
}
