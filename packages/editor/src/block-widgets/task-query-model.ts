import type { QueryResult, TypedValue } from "./query-types";
import type { ParsedTaskQuery } from "./task-query-types";

/** Column indices — must match crates/basalt-task/src/query.rs task_columns().
 *  Appending-only: indices 0..=9 are stable; Phase-2 anchor columns land at
 *  10..=12 so older rows (10 cells) still render — missing cells read as
 *  undefined and fall through the null guards. */
const COL = {
  file: 0,
  description: 1,
  status: 2,
  priority: 3,
  due: 4,
  scheduled: 5,
  tags: 6,
  urgency: 7,
  path: 8,
  line: 9,
  start: 10,
  created: 11,
  recurrence: 12,
} as const;

/** A single metadata chip (priority badge, date tag, #tag pill, etc.). */
export interface TaskRowChip {
  text: string;
  className: string;
}

/** View-model for one task row — consumed by the single DOM renderer
 *  (task-query-html.ts). */
export interface TaskRowView {
  desc: string;
  status: string;
  priority: string;
  due: string;
  scheduled: string;
  recurrence: string;
  tags: string[];
  path: string;
  line: string;
  link?: { name: string; path: string };
  chips: TaskRowChip[];
}

/** Grouped bucket of rows. */
export interface TaskRowGroup {
  key: string;
  count: number;
  rows: TaskRowView[];
}

/** Group + map raw QueryResult rows into a view-model tree. */
export function buildTaskRowGroups(
  result: QueryResult,
  parsed: ParsedTaskQuery,
): TaskRowGroup[] {
  const groupField = parsed.query.groups[0];
  if (!groupField) {
    return [
      {
        key: "",
        count: result.rows.length,
        rows: result.rows.map((r) => mapTaskRowView(r, parsed)),
      },
    ];
  }
  const buckets = new Map<string, TypedValue[][]>();
  for (const row of result.rows) {
    const key = groupKey(row, groupField);
    const list = buckets.get(key) ?? [];
    list.push(row);
    buckets.set(key, list);
  }
  return [...buckets.entries()].map(([key, rows]) => ({
    key,
    count: rows.length,
    rows: rows.map((r) => mapTaskRowView(r, parsed)),
  }));
}

/** Map a single raw QueryResult row into a view-model. */
export function mapTaskRowView(
  row: TypedValue[],
  parsed: ParsedTaskQuery,
): TaskRowView {
  const { display } = parsed;
  const desc = cellText(row[COL.description]);
  const status = cellText(row[COL.status]);
  const priority = cellText(row[COL.priority]);
  const due = dateText(row[COL.due]);
  const scheduled = dateText(row[COL.scheduled]);
  const recurrence = cellText(row[COL.recurrence]);
  const tags = listText(row[COL.tags]);
  const file = row[COL.file];
  const linkPath = file?.type === "link" ? file.path : "";
  const path = cellText(row[COL.path]) || linkPath;
  const line = cellText(row[COL.line]) || "0";

  const link =
    file?.type === "link" ? { name: file.name, path: file.path } : undefined;

  const chips: TaskRowChip[] = [];

  if (!display.hidePriority) {
    const prio = cellText(row[COL.priority]);
    const cls = priorityClass(prio);
    if (cls) chips.push({ text: priorityLabel(prio), className: cls });
  }
  if (!display.hideDue) {
    const due = row[COL.due];
    if (due?.type === "date") {
      chips.push({
        text: `\u{1F4C5} ${due.value}`,
        className: "cm-task-date--due",
      });
    }
  }
  if (!display.hideScheduled) {
    const s = row[COL.scheduled];
    if (s?.type === "date") {
      chips.push({
        text: `\u{1F6EB} ${s.value}`,
        className: "cm-task-date--scheduled",
      });
    }
  }
  if (!display.hideStart) {
    const s = row[COL.start];
    if (s?.type === "date") {
      chips.push({
        text: `\u25B6\uFE0F ${s.value}`,
        className: "cm-task-date--start",
      });
    }
  }
  if (!display.hideCreated) {
    const c = row[COL.created];
    if (c?.type === "date") {
      chips.push({
        text: `\u2795 ${c.value}`,
        className: "cm-task-date--created",
      });
    }
  }
  if (!display.hideRecurrence) {
    const r = row[COL.recurrence];
    if (r?.type === "text" && r.value) {
      chips.push({
        text: `\u{1F501} ${r.value}`,
        className: "cm-task-recurrence",
      });
    }
  }
  if (!display.hideTags) {
    const tags = row[COL.tags];
    if (tags?.type === "list") {
      for (const item of tags.items) {
        if (item.type === "text") {
          chips.push({ text: `#${item.value}`, className: "cm-task-tag" });
        }
      }
    }
  }
  if (display.showUrgency) {
    const u = row[COL.urgency];
    if (u?.type === "number") {
      chips.push({ text: `urgency ${u.value}`, className: "cm-task-urgency" });
    }
  }

  return {
    desc,
    status,
    priority,
    due,
    scheduled,
    recurrence,
    tags,
    path,
    line,
    link,
    chips,
  };
}

// ── helpers ──────────────────────────────────────────────────────────

function groupKey(row: TypedValue[], field: string): string {
  switch (field) {
    case "status":
      return cellText(row[COL.status]) || "no status";
    case "priority":
      return cellText(row[COL.priority]) || "none";
    case "due": {
      const cell = row[COL.due];
      return cell?.type === "date" ? cell.value : "no due date";
    }
    case "scheduled": {
      const cell = row[COL.scheduled];
      return cell?.type === "date" ? cell.value : "no scheduled date";
    }
    case "start": {
      const cell = row[COL.start];
      return cell?.type === "date" ? cell.value : "no start date";
    }
    case "created": {
      const cell = row[COL.created];
      return cell?.type === "date" ? cell.value : "no created date";
    }
    case "recurrence": {
      const cell = row[COL.recurrence];
      return cell?.type === "text" && cell.value ? cell.value : "no recurrence";
    }
    case "path": {
      const cell = row[COL.path];
      return cellText(cell) || "no path";
    }
    default:
      return "";
  }
}

function cellText(v: TypedValue | undefined): string {
  if (!v) return "";
  switch (v.type) {
    case "text":
      return v.value;
    case "number":
      return String(v.value);
    default:
      return "";
  }
}

function dateText(v: TypedValue | undefined): string {
  return v?.type === "date" ? v.value : "";
}

function listText(v: TypedValue | undefined): string[] {
  if (v?.type !== "list") return [];
  return v.items.flatMap((item) => (item.type === "text" ? [item.value] : []));
}

export function priorityClass(priority: string): string {
  switch (priority) {
    case "highest":
      return "cm-task-priority--highest";
    case "high":
      return "cm-task-priority--high";
    case "medium":
      return "cm-task-priority--medium";
    case "low":
      return "cm-task-priority--low";
    case "lowest":
      return "cm-task-priority--lowest";
    default:
      return "";
  }
}

export function priorityLabel(priority: string): string {
  const symbols: Record<string, string> = {
    highest: "\u{1F53A}",
    high: "\u23EB",
    medium: "\u{1F53B}",
    low: "\u{1F53D}",
    lowest: "\u23EC",
  };
  return symbols[priority] ?? "";
}
