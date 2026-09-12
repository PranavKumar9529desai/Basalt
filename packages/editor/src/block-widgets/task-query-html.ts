import { escapeHtml } from "./utils";
import type { QueryResult } from "./dql-types";
import type { ParsedTaskQuery } from "./task-query-types";
import { buildTaskRowGroups, type TaskRowView } from "./task-query-model";

/**
 * Render a task QueryResult (13-column TaskQuery shape: 10 base columns plus
 * Start/Created/Recurrence) as grouped checkbox lists with priority badges
 * and date chips. Pure DOM shell for surfaces WITHOUT the React host facet
 * (reading mode, search preview, PDF export); live preview with a host
 * renders the equivalent React tree from the same view-model.
 */
export function renderTaskQueryResult(
  result: QueryResult,
  parsed: ParsedTaskQuery,
): string {
  if (result.rows.length === 0) {
    return '<div class="cm-task-empty">No tasks found</div>';
  }
  const groups = buildTaskRowGroups(result, parsed);

  let body: string;
  if (parsed.query.groups[0]) {
    body = groups
      .map(
        (group) =>
          `<section class="cm-task-group"><h4 class="cm-task-group-title">${escapeHtml(group.key)} <span class="cm-task-group-count">${group.count}</span></h4><ul class="cm-task-list">${group.rows.map(renderRow).join("")}</ul></section>`,
      )
      .join("");
  } else {
    body = `<ul class="cm-task-list">${groups.map((group) => group.rows.map(renderRow).join("")).join("")}</ul>`;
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
  let toolbar = "";
  if (!parsed.display.hideToolbar) {
    toolbar = `<div class="cm-task-toolbar"></div>`;
  }
  return `${toolbar}${body}${footer}`;
}

function renderRow(row: TaskRowView): string {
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

  return `<li class="cm-task-item" data-path="${escapeHtml(row.path)}" data-line="${escapeHtml(row.line)}">
    <span class="cm-task-checkbox" data-status="${escapeHtml(row.status)}" data-path="${escapeHtml(row.path)}" data-line="${escapeHtml(row.line)}"></span>
    <span class="cm-task-body">
      <span class="cm-task-desc">${escapeHtml(row.desc) || "<em>Untitled task</em>"}</span>
      ${chipsHtml}
    </span>
    ${linkHtml ? `<span class="cm-task-file">${linkHtml}</span>` : ""}
    <span class="cm-task-row-actions"></span>
  </li>`;
}