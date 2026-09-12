// Human-readable explanation of a parsed ```tasks block — what the toolbar's
// "Explain" popover renders. Pure string derivation, reusable by any surface.

import type { ParsedTaskQuery, TaskDisplayOptions, TaskFilter } from "./task-query-types";
import { serializeDisplayLines } from "./task-query-instructions";

export interface TaskQueryExplain {
  filters: string[];
  sorts: string[];
  groups: string[];
  limit: string | null;
  display: string[];
  unsupported: string[];
}

/** Pretty-phrase a single filter; falls back to `field op value` verbatim. */
export function explainFilter(filter: TaskFilter): string {
  const { field, op, value } = filter;
  switch (op) {
    case "done":
      return "status is done";
    case "not_done":
      return "status is not done";
    case "is_empty":
      return `${field} is empty`;
    case "exists":
      return `${field} exists`;
    case "on":
    case "equals":
      return `${field} is ${value}`;
    case "before":
      return `${field} is before ${value}`;
    case "on_or_before":
      return `${field} is on or before ${value}`;
    case "after":
      return `${field} is after ${value}`;
    case "on_or_after":
      return `${field} is on or after ${value}`;
    case "above":
      return `${field} is above ${value}`;
    case "below":
      return `${field} is below ${value}`;
    case "includes":
      return `${field} includes ${value}`;
    default:
      return `${field} ${op} ${value}`;
  }
}

export function explainParsedTaskQuery(
  parsed: ParsedTaskQuery,
): TaskQueryExplain {
  const filters = parsed.query.filters.map(explainFilter);
  const sorts = parsed.query.sorts.map(
    (s) => `sort by ${s.field}${s.reverse ? " reverse" : ""}`,
  );
  const groups = parsed.query.groups.map((g) => `group by ${g}`);
  const limit =
    parsed.query.limit === null
      ? null
      : `limit ${parsed.query.limit}`;
  const display = explainDisplayLines(parsed.display);
  return {
    filters,
    sorts,
    groups,
    limit,
    display,
    unsupported: [...parsed.unsupported],
  };
}

function explainDisplayLines(display: TaskDisplayOptions): string[] {
  const lines = serializeDisplayLines(display);
  return lines.length > 0 ? lines : ["full mode (default)"];
}