/**
 * Block-level formatting: line prefixes (headings, lists, quotes) and the
 * block-type detection the context menu's Paragraph rows read.
 *
 * Inline markers live in `formatting.ts`; both share only the CodeMirror view.
 */
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import {
  HEADING_MARKER,
  parseListLine,
  splitQuotePrefix,
  stripBlockMarkers,
  type ParsedListLine,
} from "./block-markers";

// This module is the public editor subpath desktop commands already import,
// so the canonical list model is re-exported here instead of duplicating
// marker regexes on the app side.
export { parseListLine };
export type { ParsedListLine };

/** Which block construct the caret's line is, for menu check marks. */
export type BlockType =
  | { kind: "paragraph" }
  | { kind: "heading"; level: number }
  | { kind: "quote" }
  | { kind: "bullet-list" }
  | { kind: "numbered-list" }
  | { kind: "task-list" };

/** Splits a line into its blockquote chain and the body the block markers live on. */
function splitQuote(text: string): { quote: string; body: string } {
  const { prefix, body } = splitQuotePrefix(text);
  return { quote: prefix, body };
}

export function blockTypeOfLine(text: string): BlockType {
  const parsed = parseListLine(text);
  if (parsed.isTask) return { kind: "task-list" };
  if (parsed.markerKind === "bullet") return { kind: "bullet-list" };
  if (parsed.markerKind === "ordered") return { kind: "numbered-list" };
  if (parsed.quoteDepth > 0) return { kind: "quote" };
  const heading = HEADING_MARKER.exec(text);
  if (heading) return { kind: "heading", level: heading[1].length };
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
    const parsed = parseListLine(text);
    if (parsed.markerKind === "bullet" && !parsed.isTask) {
      return `${parsed.prefix}${parsed.content}`;
    }
    const body = text.slice(parsed.prefixLength);
    return `${parsed.prefix}- ${stripBlockMarkers(body)}`;
  });
}

export function toggleNumberedList(view: EditorView): boolean {
  let counter = 0;
  return rewriteLines(view, (text) => {
    const parsed = parseListLine(text);
    if (parsed.markerKind === "ordered") {
      return `${parsed.prefix}${text.slice(parsed.markerFrom + parsed.markerText.length)}`;
    }
    // Blank lines neither take a number nor advance the counter.
    if (text.trim() === "") return text;
    counter += 1;
    const body = text.slice(parsed.prefixLength);
    return `${parsed.prefix}${counter}. ${stripBlockMarkers(body)}`;
  });
}

export function toggleTaskList(view: EditorView): boolean {
  return rewriteLines(view, (text) => {
    const parsed = parseListLine(text);
    if (parsed.isTask) {
      return `${parsed.prefix}${parsed.markerText}${parsed.content}`;
    }
    const body = text.slice(parsed.prefixLength);
    return `${parsed.prefix}- [ ] ${stripBlockMarkers(body)}`;
  });
}

/** Removes the outermost quote level (one `>` plus an optional space). */
function stripOneQuoteLevel(text: string): string {
  const { prefix } = splitQuotePrefix(text);
  const marker = prefix.indexOf(">");
  if (marker === -1) return text;
  const after = prefix.slice(marker + 1);
  const rest = after.startsWith(" ") ? after.slice(1) : after;
  return prefix.slice(0, marker) + rest + text.slice(prefix.length);
}

export function toggleQuote(view: EditorView): boolean {
  const lines = selectedLines(view.state);
  const nonEmpty = lines.filter((line) => line.text.trim() !== "");
  const allQuoted =
    nonEmpty.length > 0 &&
    nonEmpty.every((line) => parseListLine(line.text).quoteDepth > 0);
  // Without any text to decide on (a blank line), quoting it starts the block.
  const quoteBlank = nonEmpty.length === 0;
  return rewriteLines(view, (text) => {
    if (text.trim() === "") return quoteBlank ? `> ${text}` : text;
    if (allQuoted) return stripOneQuoteLevel(text);
    return parseListLine(text).quoteDepth > 0 ? text : `> ${text}`;
  });
}
