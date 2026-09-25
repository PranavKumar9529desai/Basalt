import { DEFAULT_TASK_DISPLAY } from "../task-query-types";
import type { TaskDisplayOptions } from "../task-query-types";
import { DISPLAY_RE } from "./grammar";
import type { ParserState } from "./types";

type TaskDisplayFlag = Exclude<keyof TaskDisplayOptions, "view">;

const DISPLAY_OPTIONS: Record<string, TaskDisplayFlag> = {
  "hide priority": "hidePriority",
  "hide due date": "hideDue",
  "hide scheduled date": "hideScheduled",
  "hide start date": "hideStart",
  "hide created date": "hideCreated",
  "hide recurrence rule": "hideRecurrence",
  "hide tags": "hideTags",
  "hide task count": "hideTaskCount",
  "hide toolbar": "hideToolbar",
  "show urgency": "showUrgency",
};

export function parseDisplayLine(rest: string, state: ParserState): boolean {
  const line = rest.trim().toLowerCase();
  if (!DISPLAY_RE.test(line)) return false;
  if (line === "full mode") {
    // Full mode = default display: every hide flag off (inverse of short
    // mode, which turns some on). Snapshotting the default keeps the anchor
    // columns (start/created/recurrence) re-enabled too.
    state.display = { ...DEFAULT_TASK_DISPLAY };
    return true;
  }
  if (line === "short mode") {
    state.display.shortMode = true;
    state.display.hidePriority = true;
    state.display.hideScheduled = true;
    state.display.hideRecurrence = true;
    state.display.hideTags = true;
    return true;
  }
  if (line === "view table" || line === "view list") {
    state.display.view = line === "view table" ? "table" : "list";
    return true;
  }
  const key = DISPLAY_OPTIONS[line];
  if (!key) return false;
  state.display[key] = true;
  return true;
}
