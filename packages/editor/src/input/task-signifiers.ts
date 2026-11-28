/**
 * Task signifier parser — lightweight TS mirror of the Rust scanner
 * for use in the CM6 decoration pipeline. Every code point comes from
 * `task-signifier-schema`; this module owns only the reading of a task line.
 *
 * Parses priority emoji, date signifiers, recurrence, tags, and status
 * from a markdown task line. Runs only on visible ranges in the editor.
 */

import {
  RECURRENCE_EMOJI,
  TASK_CHECKBOX_TOKEN,
  dateFieldForEmoji,
  isSignifierEmoji,
  priorityNameForEmoji,
  statusFromCheckboxChar,
} from "./task-signifier-schema";

export {
  cycleStatus,
  dateEmoji,
  DUE_EMOJI,
  priorityColor,
  priorityEmoji,
  RECURRENCE_EMOJI,
  statusAriaLabel,
  statusFromCheckboxChar,
  statusStyle,
  statusTitle,
  statusToCheckboxChar,
  TASK_CHECKBOX_TOKEN,
  TASK_STATUS_CYCLE,
} from "./task-signifier-schema";

export interface TaskSignifiers {
  status: string;
  priority: string;
  due?: string;
  scheduled?: string;
  start?: string;
  created?: string;
  doneDate?: string;
  cancelled?: string;
  recurrence?: string;
  tags: string[];
}

/** ISO date pattern YYYY-MM-DD, optionally preceded by whitespace: the
 *  scanner accepts the glued (`📅2024-01-07`) and separated forms. */
const ISO_DATE_RE = /^\s*\d{4}-\d{2}-\d{2}/;

/**
 * Extract signifiers from a task line text.
 * Returns null if the line doesn't look like a task.
 */
export function parseTaskSignifiers(lineText: string): TaskSignifiers | null {
  // Must contain a checkbox marker from the schema-generated pattern.
  const checkboxMatch = lineText.match(TASK_CHECKBOX_TOKEN);
  if (!checkboxMatch) return null;

  const result: TaskSignifiers = {
    status: statusFromCheckboxChar(checkboxMatch[0][1]),
    priority: "none",
    tags: [],
  };

  // Code-point iteration (emoji are single code points in JS strings)
  const chars = [...lineText];

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];

    // Priority signifiers
    const priority = priorityNameForEmoji(ch);
    if (priority !== undefined) {
      result.priority = priority;
      continue;
    }

    // Date signifiers — the value may be glued (`📅2024-01-07`, the shape the
    // Rust serializer emits) or separated by whitespace (`📅 2024-01-07`).
    const field = dateFieldForEmoji(ch);
    if (field !== undefined) {
      const rest = chars.slice(i + 1).join("");
      const dateMatch = rest.match(ISO_DATE_RE);
      if (dateMatch) {
        (result as unknown as Record<string, unknown>)[field] =
          dateMatch[0].trim();
      }
      continue;
    }

    // Recurrence signifier — text until the next signifier emoji or EOL
    if (ch === RECURRENCE_EMOJI) {
      let j = i + 1;
      while (j < chars.length && (chars[j] === " " || chars[j] === "\t")) j++;
      const start = j;
      while (j < chars.length && !isSignifierEmoji(chars[j])) j++;
      result.recurrence = chars.slice(start, j).join("").trimEnd();
      i = j - 1; // the loop's i++ lands on the next signifier (or EOL)
      continue;
    }

    // Tag detection (#word at a word boundary)
    if (
      ch === "#" &&
      (i === 0 || chars[i - 1] === " " || chars[i - 1] === "\t")
    ) {
      const rest = chars.slice(i).join("");
      const tagMatch = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (tagMatch) {
        result.tags.push(tagMatch[0]);
      }
    }
  }

  return result;
}
