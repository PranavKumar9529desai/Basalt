/**
 * Task line composition — TS mirror of the Rust canonical serializer
 * (`crates/basalt-task/src/serializer.rs`). Layout:
 *
 *   `<indent>- [<status>] <description> [ <priority>] [ ➕<date>]
 *    [ 📅<date>] [ ⏳<date>] [ 🛫<date>] [ ✅<date>] [ ❌<date>]
 *    [ 🔁<rule>] [ 🆔<id>] [ ⛔<dep>]* [ 🏁<on-completion>] [ #tag]*`
 *
 * Used by the task create/edit modal so mutations become plain text
 * dispatches into the editor doc (ADR-040 — tasks are text; the editor is
 * the only file writer). Kept in sync with the Rust tests in serializer.rs.
 */

import {
  DEPENDS_ON_EMOJI,
  ON_COMPLETION_EMOJI,
  RECURRENCE_EMOJI,
  TASK_ID_EMOJI,
  dateEmoji,
  priorityEmoji,
  statusToCheckboxChar,
} from "../input/task-signifiers";

/** Priority name → canonical emoji (the Rust serializer's data format). */
export function priorityToEmoji(priority: string | undefined): string | null {
  return priority ? priorityEmoji(priority) : null;
}

export interface TaskLineParts {
  indent?: string;
  /** Status name — see `statusToCheckboxChar` (defaults to "todo"). */
  status?: string;
  description: string;
  priority?: string;
  created?: string;
  due?: string;
  scheduled?: string;
  start?: string;
  done?: string;
  cancelled?: string;
  recurrence?: string;
  id?: string;
  dependsOn?: string[];
  onCompletion?: string;
  tags?: string[];
}

/** Build the canonical checkbox line from parts (Rust serializer mirror). */
export function buildTaskLine(parts: TaskLineParts): string {
  const indent = parts.indent ?? "";
  let out = `${indent}- [${statusToCheckboxChar(parts.status ?? "todo")}] ${parts.description}`;

  const priority = priorityToEmoji(parts.priority);
  if (priority) out += ` ${priority}`;
  out += appendDate(dateEmoji("created"), parts.created);
  out += appendDate(dateEmoji("due"), parts.due);
  out += appendDate(dateEmoji("scheduled"), parts.scheduled);
  out += appendDate(dateEmoji("start"), parts.start);
  out += appendDate(dateEmoji("doneDate"), parts.done);
  out += appendDate(dateEmoji("cancelled"), parts.cancelled);
  if (parts.recurrence) out += ` ${RECURRENCE_EMOJI}${parts.recurrence}`;
  if (parts.id) out += ` ${TASK_ID_EMOJI}${parts.id}`;
  for (const dep of parts.dependsOn ?? []) out += ` ${DEPENDS_ON_EMOJI}${dep}`;
  if (parts.onCompletion) out += ` ${ON_COMPLETION_EMOJI}${parts.onCompletion}`;
  for (const tag of parts.tags ?? []) {
    out += ` #${tag.trimStart().replace(/^#/, "")}`;
  }
  return out;
}

/** Append ` <emoji><value>` when value is present (glued — Rust layout). */
function appendDate(emoji: string, value?: string): string {
  return value ? ` ${emoji}${value}` : "";
}
