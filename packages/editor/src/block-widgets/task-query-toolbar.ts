/**
 * Native (no-React) toolbar for interactive ```tasks surfaces — the DOM
 * counterpart of the retired shadcn `TaskQueryToolbar`. Controls are
 * shadcn DropdownMenu-style popovers (trigger button + absolute card with
 * item hovers, active states and checkmarks) built from plain `<details>`,
 * so `packages/editor` stays React-free. Every control carries `data-tq-*`;
 * `bindTaskQueryInteractions()` (task-query-interactions.ts) rewrites the
 * block body on click.
 */
import { escapeHtml } from "../lib/escape";
import type { QueryResult } from "./query-types";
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

/** One popover row: leading check cell + label. `checked` drives the glyph
 *  and the `--checked` accent state (shadcn item semantics). */
function item(
  attrs: string,
  label: string,
  checked = false,
  extraClass = "",
): string {
  return `<button type="button" class="cm-task-toolbar-item${checked ? " cm-task-toolbar-item--checked" : ""}${extraClass ? ` ${extraClass}` : ""}" ${attrs}><span class="cm-task-toolbar-item-check" aria-hidden="true">${checked ? "✓" : ""}</span><span>${escapeHtml(label)}</span></button>`;
}

/** Compact preset chip for single-value controls (limit grid): centered
 *  label, no check cell; `--checked` = accent border + text. */
function chip(attrs: string, label: string, checked = false): string {
  return `<button type="button" class="cm-task-limit-chip${checked ? " cm-task-limit-chip--checked" : ""}" ${attrs}>${escapeHtml(label)}</button>`;
}

/** A `<details>` popover: ghost-button trigger + absolutely positioned card. */
function popover(
  title: string,
  label: string,
  body: string,
  active = false,
  bodyClass = "",
): string {
  return `<details class="cm-task-toolbar-popover${active ? " cm-task-toolbar-popover--set" : ""}"><summary title="${escapeHtml(title)}"><span class="cm-task-toolbar-trigger-label">${escapeHtml(label)}</span></summary><div class="cm-task-toolbar-popover-body${bodyClass ? ` ${bodyClass}` : ""}">${body}</div></details>`;
}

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

  // Sort — option rows end with Ascending/Descending radio rows (disabled
  // until a field is chosen); the active field keeps its current direction
  // on re-click, new fields reset to ascending ("None" clears).
  const sortItems = [
    item(`data-tq-sort=""`, "None", !sort),
    ...SORT_OPTIONS.map(({ field, label }) =>
      item(`data-tq-sort="${field}"`, label, sort?.field === field),
    ),
  ].join("");
  const sortReverse = sort
    ? `<div class="cm-task-toolbar-sep" role="separator"></div>${item(`data-tq-sort-reverse="0"`, "Ascending ↑", !sort.reverse, "cm-task-toolbar-item--reverse")}${item(`data-tq-sort-reverse="1"`, "Descending ↓", sort.reverse, "cm-task-toolbar-item--reverse")}`
    : "";

  const groupItems = [
    item(`data-tq-group=""`, "No grouping", !group),
    ...GROUP_OPTIONS.map(({ field, label }) =>
      item(`data-tq-group="${field}"`, label, group === field),
    ),
  ].join("");

  // Limit — preset chip grid (single-click apply), a full-width custom
  // number input (Enter applies), and a "No limit" row. Single-select
  // semantics like sort/group: picking a preset or No limit closes the
  // popover; the active value is shown accent-highlighted.
  const LIMIT_PRESETS = [25, 50, 100, 250, 500];
  const activeLimit = parsed.query.limit;
  const limitBody = `<div class="cm-task-limit-grid" role="group" aria-label="Quick limits">${LIMIT_PRESETS.map((n) => chip(`data-tq-limit="${n}"`, `${n}`, activeLimit === n)).join("")}</div><div class="cm-task-limit-custom"><input type="number" min="1" class="cm-task-toolbar-limit" data-tq="limit" placeholder="Custom…" value="${activeLimit ?? ""}" aria-label="Custom limit"></div><div class="cm-task-toolbar-sep" role="separator"></div>${item(`data-tq="limit-clear"`, "No limit", activeLimit === null)}`;

  const view = parsed.display.view;
  const viewBody = [
    item(`data-tq-view="list"`, "List", view === "list"),
    item(`data-tq-view="table"`, "Table", view === "table"),
  ].join("");

  const displayItems = DISPLAY_OPTIONS.map(({ key, label }) =>
    item(`data-tq-display="${key}"`, label, parsed.display[key]),
  ).join("");
  const displayActive = DISPLAY_OPTIONS.some(({ key }) => parsed.display[key]);
  const displayBody = `${displayItems}<button type="button" class="cm-task-toolbar-reset" data-tq="display-reset">Full mode</button>`;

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

  const sortLabel = sort
    ? `Sort: ${SORT_OPTIONS.find((o) => o.field === sort.field)?.label ?? sort.field}`
    : "Sort";
  const groupLabel = group
    ? `Group: ${GROUP_OPTIONS.find((o) => o.field === group)?.label ?? group}`
    : "Group";
  const limitLabel = `Limit${parsed.query.limit !== null ? `: ${parsed.query.limit}` : ""}`;

  return `<div class="cm-task-toolbar"><span class="cm-task-toolbar-summary">${escapeHtml(summary)}</span><div class="cm-task-toolbar-controls">${popover(
    "Sort by",
    sortLabel,
    sortItems + sortReverse,
    Boolean(sort),
  )}${popover("Group by", groupLabel, groupItems, Boolean(group))}${popover(
    "Limit results",
    limitLabel,
    limitBody,
    parsed.query.limit !== null,
  )}${popover("View mode", `View: ${view === "table" ? "Table" : "List"}`, viewBody, view === "table")}${popover("Display options", "Display", displayBody, displayActive)}${
    sections.length > 0
      ? popover(
          "Explain this query",
          "?",
          sections.join(""),
          false,
          "cm-task-explain",
        )
      : ""
  }</div></div>`;
}
