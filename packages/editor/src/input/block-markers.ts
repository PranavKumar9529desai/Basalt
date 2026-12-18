/**
 * Pure block-marker parsing shared by formatting and the insert engine:
 * quote prefixes, heading/list/task markers, and the text that remains once
 * those markers are stripped. No editor state — callers pass line text in.
 */
import { TASK_CHECKBOX_TOKEN } from "./task-signifier-schema";

export const QUOTE_PREFIX = /^(\s*(?:>\s*)*)/;
export const HEADING_MARKER = /^(#{1,6})\s+/;
export const TASK_MARKER = new RegExp(
  `^[-*+]\\s+${TASK_CHECKBOX_TOKEN.source}\\s+`,
);
export const BULLET_MARKER = /^[-*+]\s+/;
export const NUMBERED_MARKER = /^\d{1,9}[.)]\s+/;

/** Splits a line into its blockquote chain and the body the block markers live on. */
export function splitQuotePrefix(text: string): {
  prefix: string;
  body: string;
} {
  const prefix = QUOTE_PREFIX.exec(text)?.[1] ?? "";
  return { prefix, body: text.slice(prefix.length) };
}

/** Removes heading and list markers from a line body. */
export function stripBlockMarkers(body: string): string {
  return body
    .replace(HEADING_MARKER, "")
    .replace(TASK_MARKER, "")
    .replace(BULLET_MARKER, "")
    .replace(NUMBERED_MARKER, "");
}

/** Length of the heading/list/task marker at the start of `body` (0 = none). */
export function blockMarkerLength(body: string): number {
  const heading = HEADING_MARKER.exec(body);
  if (heading) return heading[0].length;
  const task = TASK_MARKER.exec(body);
  if (task) return task[0].length;
  const bullet = BULLET_MARKER.exec(body);
  if (bullet) return bullet[0].length;
  const numbered = NUMBERED_MARKER.exec(body);
  if (numbered) return numbered[0].length;
  return 0;
}

/** The line with quote prefix and one block marker removed. */
export function bodyWithoutMarkers(text: string): string {
  const { body } = splitQuotePrefix(text);
  return stripBlockMarkers(body);
}
