/**
 * Block-level formatting: line prefixes (headings, lists, quotes) and the
 * block-type detection the context menu's Paragraph rows read.
 *
 * Inline markers live in `formatting.ts`; both share only the CodeMirror view.
 */
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { TASK_CHECKBOX_TOKEN } from "./task-signifier-schema";

/** Which block construct the caret's line is, for menu check marks. */
export type BlockType =
  | { kind: "paragraph" }
  | { kind: "heading"; level: number }
  | { kind: "quote" }
  | { kind: "bullet-list" }
  | { kind: "numbered-list" }
  | { kind: "task-list" };

const QUOTE_PREFIX = /^(\s*(?:>\s*)*)/;
const HEADING_MARKER = /^(#{1,6})\s+/;
const TASK_MARKER = new RegExp(
  `^[-*+]\\s+${TASK_CHECKBOX_TOKEN.source}\\s+`,
);
const BULLET_MARKER = /^[-*+]\s+/;
const NUMBERED_MARKER = /^\d{1,9}[.)]\s+/;

/** Splits a line into its blockquote chain and the body the block markers live on. */
function splitQuote(text: string): { quote: string; body: string } {
  const quote = QUOTE_PREFIX.exec(text)?.[1] ?? "";
  return { quote, body: text.slice(quote.length) };
}

/** Removes heading and list markers from a line body. */
function stripBlockMarkers(body: string): string {
  return body
    .replace(HEADING_MARKER, "")
    .replace(TASK_MARKER, "")
    .replace(BULLET_MARKER, "")
    .replace(NUMBERED_MARKER, "");
}

export function blockTypeOfLine(text: string): BlockType {
  const { quote, body } = splitQuote(text);
  if (quote.trim()) return { kind: "quote" };
  const heading = HEADING_MARKER.exec(body);
  if (heading) return { kind: "heading", level: heading[1].length };
  if (TASK_MARKER.test(body)) return { kind: "task-list" };
  if (BULLET_MARKER.test(body)) return { kind: "bullet-list" };
  if (NUMBERED_MARKER.test(body)) return { kind: "numbered-list" };
  return { kind: "paragraph" };
}

export function blockTypeAt(state: EditorState, pos: number): BlockType {
  return blockTypeOfLine(state.doc.lineAt(pos).text);
}

function selectedLines(
  state: EditorState,
): { from: number; to: number; text: string }[] {
  const seen = new Set<number>();
  const lines: { from: number; to: number; text: string }[] = [];
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to).number;
    for (let number = first; number <= last; number++) {
      if (seen.has(number)) continue;
      seen.add(number);
      lines.push(state.doc.line(number));
    }
  }
  return lines;
}

/** Rewrites every selected line; `index` is its offset inside the selection. */
function rewriteLines(
  view: EditorView,
  transform: (text: string, index: number) => string,
): boolean {
  const { state } = view;
  const changes: { from: number; to: number; insert: string }[] = [];
  selectedLines(state).forEach((line, index) => {
    const next = transform(line.text, index);
    if (next !== line.text) {
      changes.push({ from: line.from, to: line.to, insert: next });
    }
  });
  if (changes.length === 0) return false;
  view.dispatch({ changes, userEvent: "format.block" });
  view.focus();
  return true;
}

export function setHeading(
  view: EditorView,
  level: 1 | 2 | 3 | 4 | 5 | 6,
): boolean {
  return rewriteLines(view, (text) => {
    const { quote, body } = splitQuote(text);
    return `${quote}${"#".repeat(level)} ${stripBlockMarkers(body)}`;
  });
}

export function setBody(view: EditorView): boolean {
  return rewriteLines(view, (text) => {
    const { quote, body } = splitQuote(text);
    return `${quote}${stripBlockMarkers(body)}`;
  });
}

export function toggleBulletList(view: EditorView): boolean {
  return rewriteLines(view, (text) => {
    const { quote, body } = splitQuote(text);
    if (BULLET_MARKER.test(body) && !TASK_MARKER.test(body)) {
      return `${quote}${body.replace(BULLET_MARKER, "")}`;
    }
    return `${quote}- ${stripBlockMarkers(body)}`;
  });
}

export function toggleNumberedList(view: EditorView): boolean {
  return rewriteLines(view, (text, index) => {
    const { quote, body } = splitQuote(text);
    if (NUMBERED_MARKER.test(body)) {
      return `${quote}${body.replace(NUMBERED_MARKER, "")}`;
    }
    return `${quote}${index + 1}. ${stripBlockMarkers(body)}`;
  });
}

export function toggleTaskList(view: EditorView): boolean {
  return rewriteLines(view, (text) => {
    const { quote, body } = splitQuote(text);
    if (TASK_MARKER.test(body)) {
      return `${quote}${body.replace(TASK_MARKER, "- ")}`;
    }
    return `${quote}- [ ] ${stripBlockMarkers(body)}`;
  });
}

export function toggleQuote(view: EditorView): boolean {
  const allQuoted = selectedLines(view.state).every((line) =>
    /^\s*>/.test(line.text),
  );
  return rewriteLines(view, (text) =>
    allQuoted ? text.replace(/^(\s*)>\s?/, "$1") : `> ${text}`,
  );
}
