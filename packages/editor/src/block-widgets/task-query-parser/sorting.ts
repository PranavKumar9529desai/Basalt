import type { ParserState } from "./types";

const SORT_FIELDS: Record<string, string> = {
  due: "due",
  priority: "priority",
  urgency: "urgency",
  status: "status",
  "status.type": "status",
  description: "description",
  path: "path",
  filename: "path",
  scheduled: "scheduled",
  start: "start",
  created: "created",
  happens: "happens",
  line: "line",
};

export function parseSortLine(rest: string, state: ParserState): boolean {
  const m = rest.match(/^sort\s+by\s+([\w.]+)(\s+reverse)?$/);
  if (!m) return false;
  const engineField = SORT_FIELDS[m[1].toLowerCase()];
  if (!engineField) {
    state.unsupported.push(`unsupported sort: ${m[1]}`);
    return true;
  }
  state.sorts.push({ field: engineField, reverse: Boolean(m[2]) });
  return true;
}

const GROUP_FIELDS: Record<string, string> = {
  status: "status",
  "status.name": "status",
  "status.type": "status",
  due: "due",
  scheduled: "scheduled",
  start: "start",
  created: "created",
  priority: "priority",
  urgency: "urgency",
  path: "path",
  filename: "path",
  recurrence: "recurrence",
};

export function parseGroupLine(rest: string, state: ParserState): boolean {
  const m = rest.match(/^group\s+by\s+([\w.]+)$/);
  if (!m) return false;
  const engineField = GROUP_FIELDS[m[1].toLowerCase()];
  if (!engineField) {
    state.unsupported.push(`unsupported group: ${m[1]}`);
    return true;
  }
  state.groups.push(engineField);
  return true;
}

export function parseLimitLine(rest: string, state: ParserState): boolean {
  const m = rest.match(/^limit\s+(\d+)$/);
  if (!m) return false;
  state.limit = Number(m[1]);
  return true;
}
