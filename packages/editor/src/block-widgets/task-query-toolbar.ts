/**
 * Native (no-React) toolbar for interactive ```tasks surfaces — the DOM
 * counterpart of the retired shadcn `TaskQueryToolbar`. Every control
 * carries `data-tq-*` attributes; `bindTaskQueryInteractions()`
 * (task-query-interactions.ts) rewrites the block body on change.
 */
import { escapeHtml } from "./utils";
import type { QueryResult } from "./dql-types";
import type { ParsedTaskQuery } from "./task-query-types";
import { explainParsedTaskQuery } from "./task-query-explain";

const SORT_OPTIONS: Array<{ field: string; label: string }> = [
  { field: "due", label: "Due date" },
  { field: "priority", label: "Priority" },
  { field: "urgency", label: "Urgency" },
  { field: "status", label: "Status" },
  { field: "description", label: "Description" },
  { field: "path", label: "File path" },
  { field: "scheduled", label: "Scheduled" },
  { field: "start", label: "Start" },
  { field: "created", label: "Created" },
  { field: "happens", label: "Happens" },
  { field: "line", label: "Line" },
];

const GROUP_OPTIONS: Array<{ field: string; label: string }> = [
  { field: "status", label: "Status" },
  { field: "priority", label: "Priority" },
  { field: "urgency", label: "Urgency" },
  { field: "due", label: "Due date" },
  { field: "scheduled", label: "Scheduled" },
  { field: "start", label: "Start" },
  { field: "created", label: "Created" },
  { field: "path", label: "File path" },
  { field: "recurrence", label: "Recurrence" },
];

const DISPLAY_OPTIONS: Array<{
  key:
    | "hidePriority"
    | "hideDue"
    | "hideScheduled"
    | "hideStart"
    | "hideCreated"
    | "hideRecurrence"
    | "hideTags"
    | "hideTaskCount"
    | "showUrgency";
  label: string;
}> = [
  { key: "hidePriority", label: "Hide priority" },
  { key: "hideDue", label: "Hide due date" },
  { key: "hideScheduled", label: "Hide scheduled date" },
  { key: "hideStart", label: "Hide start date" },
  { key: "hideCreated", label: "Hide created date" },
  { key: "hideRecurrence", label: "Hide recurrence rule" },
  { key: "hideTags", label: "Hide tags" },
  { key: "hideTaskCount", label: "Hide task count" },
  { key: "showUrgency", label: "Show urgency" },
];

export function renderTaskToolbar(
  result: QueryResult,
  parsed: ParsedTaskQuery,
): string {
  const sort = parsed.query.sorts[0];
  const group = parsed.query.groups[0] ?? "";
  const summary =
    result.rows.length > 0
      ? result.total > result.rows.length
        ? `${result.rows.length} of ${result.total} tasks`
        : `${result.total} task${result.total === 1 ? "" : "s"}`
      : "No tasks";

  const sortOptions = [
    '<option value="">None</option>',
    ...SORT_OPTIONS.map(
      ({ field, label }) =>
        `<option value="${field}"${field === sort?.field ? " selected" : ""}>${label}</option>`,
    ),
  ].join("");

  const groupOptions = [
    '<option value="">No grouping</option>',
    ...GROUP_OPTIONS.map(
      ({ field, label }) =>
        `<option value="${field}"${field === group ? " selected" : ""}>${label}</option>`,
    ),
  ].join("");

  const displayToggles = DISPLAY_OPTIONS.map(({ key, label }) => {
    const checked = parsed.display[key] ? " checked" : "";
    return `<label class="cm-task-toolbar-toggle"><input type="checkbox" data-tq-display="${key}"${checked}><span>${label}</span></label>`;
  }).join("");

  const explain = explainParsedTaskQuery(parsed);
  const sections: string[] = [];
  const addSection = (title: string, items: string[], danger = false) => {
    if (items.length === 0) return;
    sections.push(
      `<div class="cm-task-explain-section${danger ? " cm-task-explain-section--danger" : ""}"><span class="cm-task-explain-title">${escapeHtml(title)}</span><ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul></div>`,
    );
  };
  addSection("Filters", explain.filters);
  addSection("Sort", explain.sorts);
  addSection("Group", explain.groups);
  if (explain.limit) addSection("Limit", [explain.limit]);
  addSection("Display", explain.display);
  addSection("Unsupported", explain.unsupported, true);

  return `<div class="cm-task-toolbar"><span class="cm-task-toolbar-summary">${escapeHtml(summary)}</span><div class="cm-task-toolbar-controls"><label class="cm-task-toolbar-field" title="Sort by"><span>Sort</span><select data-tq="sort">${sortOptions}</select>${sort ? `<button type="button" class="cm-task-toolbar-icon" data-tq="sort-reverse" aria-pressed="${sort.reverse ? "true" : "false"}" title="${sort.reverse ? "Sort descending — click for ascending" : "Sort ascending — click for descending"}">${sort.reverse ? "↓" : "↑"}</button>` : ""}</label><label class="cm-task-toolbar-field" title="Group by"><span>Group</span><select data-tq="group">${groupOptions}</select></label><label class="cm-task-toolbar-field" title="Limit results"><span>Limit</span><input type="number" min="1" data-tq="limit" placeholder="∞" value="${parsed.query.limit ?? ""}"><button type="button" class="cm-task-toolbar-icon" data-tq="limit-clear" title="Clear limit">×</button></label><details class="cm-task-toolbar-popover"><summary title="Display options">Display</summary><div class="cm-task-toolbar-popover-body">${displayToggles}<button type="button" class="cm-task-toolbar-reset" data-tq="display-reset">Full mode</button></div></details>${sections.length > 0 ? `<details class="cm-task-toolbar-popover"><summary title="Explain this query">?</summary><div class="cm-task-toolbar-popover-body cm-task-explain">${sections.join("")}</div></details>` : ""}</div></div>`;
}