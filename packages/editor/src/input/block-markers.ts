/**
 * Pure block-marker parsing shared by formatting and the insert engine:
 * quote prefixes, heading/list/task markers, and the text that remains once
 * those markers are stripped. No editor state — callers pass line text in.
 *
 * `parseListLine` is the canonical list-line model Wave 2 features (Enter,
 * Backspace, Smart Home, Outliner, renumbering, formatting, task insert)
 * share. The older regex exports below stay intact while those migrate.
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

// ---------------------------------------------------------------------------
// Canonical list-line model
// ---------------------------------------------------------------------------

export type ListMarkerKind = "bullet" | "ordered" | "none";
export type BulletChar = "-" | "*" | "+";
export type OrderedDelimiter = "." | ")";

export interface ParsedListLine {
  /** Original line text. */
  raw: string;
  /** Leading blockquote chain, up to the last `>` plus one optional space. */
  quotePrefix: string;
  /** Number of `>` characters in `quotePrefix`. */
  quoteDepth: number;
  /** Whitespace between the quote chain and the marker/content. */
  indent: string;
  /** Visual width of `indent`, tabs advancing to `tabSize` stops. */
  indentColumns: number;
  /** `quotePrefix + indent`: everything before the marker/content. */
  prefix: string;
  prefixLength: number;
  markerKind: ListMarkerKind;
  bulletChar: BulletChar | null;
  /** Integer value for 1..9 digit ordered markers, else null. */
  orderedNumber: number | null;
  orderedDelimiter: OrderedDelimiter | null;
  /** Full list marker including trailing whitespace, e.g. `"- "`, `"12) "`. */
  markerText: string;
  /** Checkbox status character from `TASK_SIGNIFIER_SCHEMA`, else null. */
  taskChar: string | null;
  /** Checkbox token plus trailing whitespace, e.g. `"[ ] "`, else `""`. */
  taskToken: string;
  /** Start offset of the list marker (equals `prefixLength`). */
  markerFrom: number;
  /** End offset of marker + optional task checkbox + trailing whitespace. */
  markerTo: number;
  /** Start offset of the item text (equals `markerTo`). */
  contentFrom: number;
  content: string;
  isEmptyContent: boolean;
  isThematicBreak: boolean;
  isList: boolean;
  isTask: boolean;
}

const LEADING_INDENT = /^[ \t]*/;
const MARKER_WHITESPACE = /^[ \t]+/;
const BULLET_WITH_SPACE = /^([-*+])[ \t]+/;
const ORDERED_WITH_SPACE = /^(\d{1,9})([.)])[ \t]+/;
/** Markdown thematic break: 3+ matching `-`, `*` or `_` with optional spaces. */
const THEMATIC_BREAK = /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;

/** Visual column width of indentation, tabs advancing to the next tab stop. */
export function indentColumnsOf(indent: string, tabSize = 4): number {
  let columns = 0;
  for (const char of indent) {
    if (char === "\t") columns += tabSize - (columns % tabSize);
    else columns += 1;
  }
  return columns;
}

interface QuoteChain {
  quotePrefix: string;
  quoteDepth: number;
}

/**
 * The blockquote chain at line start. Whitespace before each `>` belongs to
 * the chain; after a `>` at most one ASCII space is consumed, so further
 * spaces read as list indentation.
 */
function splitQuoteChain(text: string): QuoteChain {
  let cursor = 0;
  let quoteDepth = 0;
  while (cursor < text.length) {
    let probe = cursor;
    while (text[probe] === " " || text[probe] === "\t") probe += 1;
    if (text[probe] !== ">") break;
    probe += 1;
    if (text[probe] === " ") probe += 1;
    cursor = probe;
    quoteDepth += 1;
  }
  return { quotePrefix: text.slice(0, cursor), quoteDepth };
}

/**
 * Parses one line into the canonical list model: quote chain, indent columns,
 * bullet/ordered marker, optional task checkbox, and exact content offsets.
 * Pure and allocation-light, with no editor state involved.
 */
export function parseListLine(text: string, tabSize = 4): ParsedListLine {
  const { quotePrefix, quoteDepth } = splitQuoteChain(text);
  const indent = LEADING_INDENT.exec(text.slice(quotePrefix.length))?.[0] ?? "";
  const prefix = quotePrefix + indent;
  const prefixLength = prefix.length;
  const rest = text.slice(prefixLength);
  const isThematicBreak = THEMATIC_BREAK.test(rest);

  let markerKind: ListMarkerKind = "none";
  let bulletChar: BulletChar | null = null;
  let orderedNumber: number | null = null;
  let orderedDelimiter: OrderedDelimiter | null = null;
  let markerLength = 0;

  if (!isThematicBreak) {
    const bullet = BULLET_WITH_SPACE.exec(rest);
    if (bullet) {
      markerKind = "bullet";
      bulletChar = bullet[1] as BulletChar;
      markerLength = bullet[0].length;
    } else {
      const ordered = ORDERED_WITH_SPACE.exec(rest);
      if (ordered) {
        markerKind = "ordered";
        orderedNumber = Number.parseInt(ordered[1], 10);
        orderedDelimiter = ordered[2] as OrderedDelimiter;
        markerLength = ordered[0].length;
      }
    }
  }

  let taskChar: string | null = null;
  let taskToken = "";
  if (markerKind !== "none") {
    const afterMarker = rest.slice(markerLength);
    const checkbox = TASK_CHECKBOX_TOKEN.exec(afterMarker);
    if (checkbox && checkbox.index === 0) {
      const trailing = MARKER_WHITESPACE.exec(
        afterMarker.slice(checkbox[0].length),
      )?.[0];
      if (trailing) {
        taskChar = checkbox[0].slice(1, -1);
        taskToken = checkbox[0] + trailing;
      }
    }
  }

  const markerText = rest.slice(0, markerLength);
  const markerTo = prefixLength + markerLength + taskToken.length;
  const content = text.slice(markerTo);

  return {
    raw: text,
    quotePrefix,
    quoteDepth,
    indent,
    indentColumns: indentColumnsOf(indent, tabSize),
    prefix,
    prefixLength,
    markerKind,
    bulletChar,
    orderedNumber,
    orderedDelimiter,
    markerText,
    taskChar,
    taskToken,
    markerFrom: prefixLength,
    markerTo,
    contentFrom: markerTo,
    content,
    isEmptyContent: content.trim().length === 0,
    isThematicBreak,
    isList: markerKind !== "none",
    isTask: taskChar !== null,
  };
}

/**
 * Rebuilds a list marker (plus checkbox when present) from a parsed line,
 * e.g. `"- "`, `"2. "`, `"- [ ] "`, `"2) [ ] "`.
 */
export function buildListMarker(
  parsed: Pick<
    ParsedListLine,
    | "markerKind"
    | "bulletChar"
    | "orderedNumber"
    | "orderedDelimiter"
    | "taskChar"
  >,
  options?: { nextNumber?: number; resetTaskToUnchecked?: boolean },
): string {
  if (parsed.markerKind === "none") return "";
  let marker: string;
  if (parsed.markerKind === "bullet") {
    marker = `${parsed.bulletChar ?? "-"} `;
  } else {
    const number = options?.nextNumber ?? parsed.orderedNumber ?? 1;
    marker = `${number}${parsed.orderedDelimiter ?? "."} `;
  }
  if (parsed.taskChar !== null) {
    const char = options?.resetTaskToUnchecked ? " " : parsed.taskChar;
    marker += `[${char}] `;
  }
  return marker;
}
