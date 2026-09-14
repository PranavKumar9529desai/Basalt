// Pure row-body rewrite helpers for the ```tasks toolbar.
// The toolbar serializes a UI snapshot into instruction lines and rewrites
// only the lines it owns (sort/group/limit/display); filter and comment
// lines survive untouched. Round-trips through parseTaskQuery exactly:
// serializing a state then parsing it yields the same state.

import type {
  TaskDisplayOptions,
  TaskSort,
  TaskView,
} from "./task-query-types";
import { splitInstructionChunks } from "./task-query-parser";

/** Display instructions the builder owns, keyed to TaskDisplayOptions flags. */
const DISPLAY_LINE: Array<[keyof TaskDisplayOptions, string]> = [
  ["hidePriority", "hide priority"],
  ["hideDue", "hide due date"],
  ["hideScheduled", "hide scheduled date"],
  ["hideStart", "hide start date"],
  ["hideCreated", "hide created date"],
  ["hideRecurrence", "hide recurrence rule"],
  ["hideTags", "hide tags"],
  ["hideTaskCount", "hide task count"],
  ["hideToolbar", "hide toolbar"],
  ["showUrgency", "show urgency"],
];

const SORT_LINE_RE = /^sort by /i;
const GROUP_LINE_RE = /^group by /i;
const LIMIT_LINE_RE = /^limit \d+$/;
const VIEW_LINE_RE = /^view (?:list|table)$/i;

/** Flags `short mode` already sets; not re-emitted when shortMode is on. */
const SHORT_MODE_IMPLIES: ReadonlySet<keyof TaskDisplayOptions> = new Set([
  "hidePriority",
  "hideScheduled",
  "hideRecurrence",
  "hideTags",
]);

/** True when a line is owned by the builder — replaced/removed on rewrite. */
export function isOwnedInstructionLine(rawLine: string): boolean {
  const line = rawLine.trim();
  if (SORT_LINE_RE.test(line) || GROUP_LINE_RE.test(line)) return true;
  if (LIMIT_LINE_RE.test(line)) return true;
  if (VIEW_LINE_RE.test(line)) return true;
  const low = line.toLowerCase();
  if (low === "full mode" || low === "short mode") return true;
  return DISPLAY_LINE.some(([, text]) => low === text);
}

/** Serialize a display snapshot to instruction lines (parser round-trip). */
export function serializeDisplayLines(display: TaskDisplayOptions): string[] {
  const lines: string[] = [];
  if (display.view !== "table") lines.push(`view ${display.view}`);
  if (display.shortMode) lines.push("short mode");
  for (const [key, text] of DISPLAY_LINE) {
    if (!display[key]) continue;
    if (display.shortMode && SHORT_MODE_IMPLIES.has(key)) continue;
    lines.push(text);
  }
  return lines;
}

export function serializeSortLine(sort: TaskSort): string {
  return `sort by ${sort.field}${sort.reverse ? " reverse" : ""}`;
}

/** Edits applied by the toolbar. Omitted groups leave their lines untouched. */
export interface TaskQueryBodyEdits {
  /** Full desired display snapshot — replaces every owned display line. */
  display?: TaskDisplayOptions;
  /** Full desired sort list — replaces every `sort by` line ([] removes). */
  sorts?: TaskSort[];
  /** Group field to keep as the single `group by` line (null removes). */
  group?: string | null;
  /** Limit value (null removes the `limit` line). */
  limit?: number | null;
  /** Render mode for the result surface. */
  view?: TaskView;
}

/**
 * Rewrite a ```tasks block body to match the requested toolbar state.
 * Owned lines are dropped, filters/comments preserved in order, and the
 * new owned lines are appended — parser semantics are order-insensitive.
 */
export function rewriteTaskQueryBody(
  body: string,
  edits: TaskQueryBodyEdits,
): string {
  const kept: string[] = [];
  for (const raw of body.split("\n")) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith("#")) {
      kept.push(raw.trimEnd());
      continue;
    }
    const chunks = splitInstructionChunks(trimmed);
    if (!chunks) {
      kept.push(raw.trimEnd());
      continue;
    }
    // Combined one-liners ("not done limit 20") are split so the owned
    // instruction is actually replaced/removed by the toolbar edit below —
    // otherwise "Clear limit" would leave the embedded `limit` alive.
    for (const chunk of chunks) {
      if (!isOwnedInstructionLine(chunk)) kept.push(chunk);
    }
  }
  const added: string[] = [];
  if (edits.display !== undefined) {
    added.push(...serializeDisplayLines(edits.display));
  }
  if (edits.sorts !== undefined) {
    added.push(...edits.sorts.map(serializeSortLine));
  }
  if (edits.group !== undefined) {
    if (edits.group) added.push(`group by ${edits.group}`);
  }
  if (edits.limit !== undefined) {
    if (edits.limit !== null) added.push(`limit ${edits.limit}`);
  }
  if (edits.view !== undefined) added.push(`view ${edits.view}`);
  return [...kept, ...added].join("\n") + "\n";
}
