/**
 * THE single renderer for ```tasks query results (ADR-022 principle: live,
 * reading, search preview and PDF export show the same widget bytes).
 *
 * Emits plain DOM markup (no React — packages/editor purity, ADR-005/019):
 * - `interactive: false` (reading / search preview / PDF): static rows,
 *   `span` checkboxes, no chrome.
 * - `interactive: true` (live preview): the SAME structure plus the native
 *   toolbar (`renderTaskToolbar`) and per-row action menus
 *   (`renderTaskRowMenu`), with `button` checkboxes. Interactivity is bound
 *   by `bindTaskQueryInteractions()` in task-query-interactions.ts after the
 *   widget swaps content in.
 *
 * All styling comes from the shared `TASK_WIDGET_THEME` in
 * `task-query-theme.ts` — one stylesheet for every surface (ADR-001 tokens).
 */
import { escapeHtml } from "../lib/escape";
import type { QueryResult } from "./query-types";
import type { ParsedTaskQuery } from "./task-query-types";
import {
  buildTaskRowGroups,
  priorityClass,
  priorityLabel,
  type TaskRowView,
} from "./task-query-model";
import { renderTaskToolbar } from "./task-query-toolbar";
import { renderTaskRowMenu } from "./task-query-row-menu";

/** Render-mode toggle for the single emitter. */
export interface TaskQueryRenderOptions {
  /** Interactive surface (live preview): toolbar, row menus, buttons. */
  interactive?: boolean;
  rowLimit?: number;
}

export function renderTaskQueryResult(
  result: QueryResult,
  parsed: ParsedTaskQuery,
  options: TaskQueryRenderOptions = {},
): string {
  if (result.rows.length === 0) {
    return '<div class="cm-task-empty">No tasks found</div>';
  }
  const interactive = options.interactive === true;
  const rowLimit = options.rowLimit ?? 100;
  const windowed = result.rows.length > rowLimit;
  const visibleResult = { ...result, rows: result.rows.slice(0, rowLimit) };
  const groups = buildTaskRowGroups(visibleResult, parsed);

  let body: string;
  const render = parsed.display.view === "table" ? renderTable : renderRow;
  if (parsed.query.groups[0]) {
    body = groups
      .map(
        (group) =>
          `<section class="cm-task-group"><h4 class="cm-task-group-title">${escapeHtml(group.key)} <span class="cm-task-group-count">${group.count}</span></h4>${parsed.display.view === "table" ? renderTableHeader() : ""}<ul class="${parsed.display.view === "table" ? "cm-task-table" : "cm-task-list"}">${group.rows.map((row) => render(row, interactive)).join("")}</ul></section>`,
      )
      .join("");
  } else {
    body =
      parsed.display.view === "table"
        ? `${renderTableHeader()}<ul class="cm-task-table">${groups.map((group) => group.rows.map((row) => render(row, interactive)).join("")).join("")}</ul>`
        : `<ul class="cm-task-list">${groups.map((group) => group.rows.map((row) => render(row, interactive)).join("")).join("")}</ul>`;
  }

  let toolbar = "";
  if (interactive && !parsed.display.hideToolbar) {
    toolbar = renderTaskToolbar(result, parsed);
  }

  let footer = "";
  if (!parsed.display.hideTaskCount) {
    const shown =
      result.total > visibleResult.rows.length
        ? `${visibleResult.rows.length} of ${result.total} tasks`
        : `${result.total} task${result.total === 1 ? "" : "s"}`;
    footer = `<div class="cm-task-footer">${shown}</div>`;
  }
  if (parsed.unsupported.length > 0) {
    footer += `<div class="cm-task-unsupported">Unsupported: ${parsed.unsupported.map(escapeHtml).join(" · ")}</div>`;
  }
  const more = windowed
    ? `<button type="button" class="cm-task-show-more" data-tq-show-more>Show more</button>`
    : "";
  return `${toolbar}${body}${more}${footer}`;
}

function renderRow(row: TaskRowView, interactive: boolean): string {
  const chipsHtml = row.chips.length
    ? `<span class="cm-task-chips">${row.chips
        .map(
          (chip) =>
            `<span class="cm-task-chip ${chip.className}">${escapeHtml(chip.text)}</span>`,
        )
        .join("")}</span>`
    : "";
  const linkHtml = row.link
    ? `<a class="cm-task-backlink internal-link" href="#" data-name="${escapeHtml(row.link.name)}" data-path="${escapeHtml(row.link.path)}">${escapeHtml(row.link.name)}</a>`
    : "";
  const fileHtml = row.link
    ? `<span class="cm-task-file">${linkHtml}</span>`
    : "";
  const checkbox = interactive
    ? `<button type="button" class="cm-task-checkbox" data-tq-toggle data-status="${escapeHtml(row.status)}" data-path="${escapeHtml(row.path)}" data-line="${escapeHtml(row.line)}"></button>`
    : `<span class="cm-task-checkbox" data-status="${escapeHtml(row.status)}" data-path="${escapeHtml(row.path)}" data-line="${escapeHtml(row.line)}"></span>`;
  const menu = interactive ? renderTaskRowMenu(row) : "";
  return `<li class="cm-task-item" data-path="${escapeHtml(row.path)}" data-line="${escapeHtml(row.line)}">${checkbox}<span class="cm-task-body"><span class="cm-task-desc">${escapeHtml(row.desc) || "<em>Untitled task</em>"}</span>${chipsHtml}</span>${fileHtml}${menu}</li>`;
}

function renderTableHeader(): string {
  return `<div class="cm-task-table-header" role="row"><span>Status</span><span>Task</span><span>Priority</span><span>Due</span><span>Tags</span><span>Source</span></div>`;
}

function renderTable(row: TaskRowView, interactive: boolean): string {
  const statusTitle = taskStatusTitle(row.status);
  const checkbox = interactive
    ? `<button type="button" class="cm-task-checkbox" title="${statusTitle}" aria-label="${statusTitle}" data-tq-toggle data-status="${escapeHtml(row.status)}" data-path="${escapeHtml(row.path)}" data-line="${escapeHtml(row.line)}"></button>`
    : `<span class="cm-task-checkbox" title="${statusTitle}" aria-label="${statusTitle}" data-status="${escapeHtml(row.status)}" data-path="${escapeHtml(row.path)}" data-line="${escapeHtml(row.line)}"></span>`;
  const priority =
    row.priority && row.priority !== "none"
      ? `<span class="cm-task-chip ${priorityClass(row.priority)}">${escapeHtml(priorityLabel(row.priority))}</span>`
      : `<span class="cm-task-table-muted">—</span>`;
  const due = row.due
    ? `<span class="cm-task-chip cm-task-date--due">📅 ${escapeHtml(row.due)}</span>`
    : `<span class="cm-task-table-muted">—</span>`;
  const tags = row.tags.length
    ? row.tags
        .map(
          (tag) =>
            `<span class="cm-task-chip cm-task-tag">#${escapeHtml(tag)}</span>`,
        )
        .join("")
    : `<span class="cm-task-table-muted">—</span>`;
  const extraChips = row.chips
    .filter(
      (chip) =>
        !chip.className.includes("priority") &&
        !chip.className.includes("date--due") &&
        chip.className !== "cm-task-tag",
    )
    .map(
      (chip) =>
        `<span class="cm-task-chip ${chip.className}">${escapeHtml(chip.text)}</span>`,
    )
    .join("");
  const source = row.link
    ? `<a class="cm-task-backlink internal-link" href="#" data-name="${escapeHtml(row.link.name)}" data-path="${escapeHtml(row.link.path)}">${escapeHtml(row.link.name)}</a><span class="cm-task-table-line">:${escapeHtml(row.line)}</span>`
    : escapeHtml(row.path);
  const menu = interactive ? renderTaskRowMenu(row) : "";
  return `<li class="cm-task-table-row" data-path="${escapeHtml(row.path)}" data-line="${escapeHtml(row.line)}"><span class="cm-task-table-status">${checkbox}</span><span class="cm-task-table-task">${escapeHtml(row.desc) || "<em>Untitled task</em>"}${extraChips ? `<span class="cm-task-table-secondary">${extraChips}</span>` : ""}</span><span>${priority}</span><span>${due}</span><span class="cm-task-table-tags">${tags}</span><span class="cm-task-table-source">${source}${menu}</span></li>`;
}

function taskStatusTitle(status: string): string {
  switch (status) {
    case "done":
      return "Done";
    case "in_progress":
      return "In progress";
    case "on_hold":
      return "On hold";
    case "cancelled":
      return "Cancelled";
    default:
      return "Todo";
  }
}
