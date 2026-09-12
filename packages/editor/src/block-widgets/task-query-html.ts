/**
 * THE single renderer for ```tasks query results (ADR-029 principle: live,
 * reading, search preview and PDF export show the same widget bytes).
 *
 * Emits plain DOM markup (no React — packages/editor purity, ADR-007/019):
 * - `interactive: false` (reading / search preview / PDF): static rows,
 *   `span` checkboxes, no chrome.
 * - `interactive: true` (live preview): the SAME structure plus the native
 *   toolbar (`renderTaskToolbar`) and per-row action menus
 *   (`renderTaskRowMenu`), with `button` checkboxes. Interactivity is bound
 *   by `bindTaskQueryInteractions()` in task-query-interactions.ts after the
 *   widget swaps content in.
 *
 * All styling comes from the shared `TASK_WIDGET_THEME` in
 * `task-query-theme.ts` — one stylesheet for every surface (ADR-002 tokens).
 */
import { escapeHtml } from "./utils";
import type { QueryResult } from "./dql-types";
import type { ParsedTaskQuery } from "./task-query-types";
import { buildTaskRowGroups, type TaskRowView } from "./task-query-model";
import { renderTaskToolbar } from "./task-query-toolbar";
import { renderTaskRowMenu } from "./task-query-row-menu";

/** Render-mode toggle for the single emitter. */
export interface TaskQueryRenderOptions {
  /** Interactive surface (live preview): toolbar, row menus, buttons. */
  interactive?: boolean;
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
  const groups = buildTaskRowGroups(result, parsed);

  let body: string;
  if (parsed.query.groups[0]) {
    body = groups
      .map(
        (group) =>
          `<section class="cm-task-group"><h4 class="cm-task-group-title">${escapeHtml(group.key)} <span class="cm-task-group-count">${group.count}</span></h4><ul class="cm-task-list">${group.rows.map((row) => renderRow(row, interactive)).join("")}</ul></section>`,
      )
      .join("");
  } else {
    body = `<ul class="cm-task-list">${groups.map((group) => group.rows.map((row) => renderRow(row, interactive)).join("")).join("")}</ul>`;
  }

  let toolbar = "";
  if (interactive && !parsed.display.hideToolbar) {
    toolbar = renderTaskToolbar(result, parsed);
  }

  let footer = "";
  if (!parsed.display.hideTaskCount) {
    const shown =
      result.total > result.rows.length
        ? `${result.rows.length} of ${result.total} tasks`
        : `${result.total} task${result.total === 1 ? "" : "s"}`;
    footer = `<div class="cm-task-footer">${shown}</div>`;
  }
  if (parsed.unsupported.length > 0) {
    footer += `<div class="cm-task-unsupported">Unsupported: ${parsed.unsupported.map(escapeHtml).join(" · ")}</div>`;
  }
  return `${toolbar}${body}${footer}`;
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
  const fileHtml = row.link ? `<span class="cm-task-file">${linkHtml}</span>` : "";
  const checkbox = interactive
    ? `<button type="button" class="cm-task-checkbox" data-tq-toggle data-status="${escapeHtml(row.status)}" data-path="${escapeHtml(row.path)}" data-line="${escapeHtml(row.line)}"></button>`
    : `<span class="cm-task-checkbox" data-status="${escapeHtml(row.status)}" data-path="${escapeHtml(row.path)}" data-line="${escapeHtml(row.line)}"></span>`;
  const menu = interactive ? renderTaskRowMenu(row) : "";
  return `<li class="cm-task-item" data-path="${escapeHtml(row.path)}" data-line="${escapeHtml(row.line)}">${checkbox}<span class="cm-task-body"><span class="cm-task-desc">${escapeHtml(row.desc) || "<em>Untitled task</em>"}</span>${chipsHtml}</span>${fileHtml}${menu}</li>`;
}