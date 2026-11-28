import { escapeHtml } from "../lib/escape";
import type { DurationValue, TypedValue, QueryResult } from "./query-types";

function renderCellHtml(value: TypedValue): string {
  switch (value.type) {
    case "text":
      return escapeHtml(value.value);
    case "number":
      return String(value.value);
    case "date":
    case "datetime":
      return `<span class="cm-dql-date">${escapeHtml(value.value)}</span>`;
    case "checkbox":
      return value.value
        ? '<span class="cm-dql-check cm-dql-check--on">✓</span>'
        : '<span class="cm-dql-check cm-dql-check--off">✗</span>';
    case "link":
      return `<a class="internal-link cm-dql-link" data-href="${escapeHtml(value.path)}" data-name="${escapeHtml(value.name)}">${escapeHtml(value.name)}</a>`;
    case "list":
      return value.items.map(renderCellHtml).join(", ");
    case "duration":
      return escapeHtml(formatDuration(value.value));
    case "object":
      return escapeHtml(
        `{ ${Object.entries(value.value)
          .filter(([, item]) => item !== undefined)
          .map(([key, item]) => `${key}: ${plainValue(item!)}`)
          .join(", ")} }`,
      );
    case "null":
      return '<span class="cm-dql-null">—</span>';
  }
}

function plainValue(value: TypedValue): string {
  switch (value.type) {
    case "text":
      return value.value;
    case "number":
      return String(value.value);
    case "date":
    case "datetime":
      return value.value;
    case "checkbox":
      return String(value.value);
    case "link":
      return value.name;
    case "list":
      return value.items.map(plainValue).join(", ");
    case "duration":
      return formatDuration(value.value);
    case "object":
      return `{ ${Object.entries(value.value)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => `${key}: ${plainValue(item!)}`)
        .join(", ")} }`;
    case "null":
      return "";
  }
}

function formatDuration(value: DurationValue): string {
  const days = value.days + value.weeks * 7;
  const units: Array<[number, string]> = [
    [value.years, "year"],
    [value.months, "month"],
    [days, "day"],
    [value.hours, "hour"],
    [value.minutes, "minute"],
    [value.seconds, "second"],
    [value.milliseconds, "millisecond"],
  ];
  const parts = units
    .filter(([amount]) => amount !== 0)
    .map(
      ([amount, unit]) =>
        `${amount} ${unit}${Math.abs(amount) === 1 ? "" : "s"}`,
    );
  return parts.length > 0 ? parts.join(", ") : "0 seconds";
}

function renderTableHtml(result: QueryResult): string {
  if (result.columns.length === 0 || result.rows.length === 0) {
    return '<div class="cm-dql-empty">No results</div>';
  }
  const headerHtml = result.columns
    .map((col) => `<th class="cm-dql-th">${escapeHtml(col.name)}</th>`)
    .join("");
  const rowsHtml = result.rows
    .map(
      (row) =>
        `<tr>${row.map((cell) => `<td class="cm-dql-td">${renderCellHtml(cell)}</td>`).join("")}</tr>`,
    )
    .join("");
  const footer =
    result.total > result.rows.length
      ? `<div class="cm-dql-footer">Showing ${result.rows.length} of ${result.total}</div>`
      : "";
  return `<div class="cm-dql-table-container"><table class="cm-dql-table"><thead><tr>${headerHtml}</tr></thead><tbody>${rowsHtml}</tbody></table></div>${footer}`;
}

function renderListHtml(result: QueryResult): string {
  if (result.rows.length === 0) {
    return '<div class="cm-dql-empty">No results</div>';
  }
  const itemsHtml = result.rows
    .map((row) => {
      const cell = row[0];
      return cell
        ? `<li class="cm-dql-list-item">${renderCellHtml(cell)}</li>`
        : "";
    })
    .join("");
  const footer =
    result.total > result.rows.length
      ? `<div class="cm-dql-footer">Showing ${result.rows.length} of ${result.total}</div>`
      : "";
  return `<ul class="cm-dql-list">${itemsHtml}</ul>${footer}`;
}

function renderTaskHtml(result: QueryResult): string {
  if (result.rows.length === 0) {
    return '<div class="cm-dql-empty">No results</div>';
  }
  const itemsHtml = result.rows
    .map((row) => {
      const linkCell = row[0];
      const taskCell = row[1];
      const linkHtml = linkCell ? renderCellHtml(linkCell) : "";
      const taskText = taskCell?.type === "text" ? taskCell.value : "";
      return `<li class="cm-dql-task-item"><span class="cm-dql-task-link">${linkHtml}</span> <span class="cm-dql-task-text">${escapeHtml(taskText)}</span></li>`;
    })
    .join("");
  const footer =
    result.total > result.rows.length
      ? `<div class="cm-dql-footer">Showing ${result.rows.length} of ${result.total}</div>`
      : "";
  return `<ul class="cm-dql-task-list">${itemsHtml}</ul>${footer}`;
}

export function renderDqlResult(
  result: QueryResult,
  options: { rowLimit?: number; interactive?: boolean } = {},
): string {
  const limit = options.rowLimit ?? 100;
  const truncated = result.rows.length > limit;
  const visible = { ...result, rows: result.rows.slice(0, limit) };
  // LIST: 1 column "File" with type "link"
  const isList =
    result.columns.length === 1 &&
    result.columns[0].type === "link" &&
    result.columns[0].name === "File";
  // TASK: 2 columns "File" + "Task"
  const isTask =
    result.columns.length === 2 &&
    result.columns[0].type === "link" &&
    result.columns[1].name === "Task";

  const html = isList
    ? renderListHtml(visible)
    : isTask
      ? renderTaskHtml(visible)
      : renderTableHtml(visible);
  return truncated
    ? html.replace(
        /(<div class="cm-dql-footer">|$)/,
        '<button type="button" class="cm-dql-show-more">Show more</button>$1',
      )
    : html;
}
