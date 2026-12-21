/**
 * Reactive ordered-list renumbering.
 *
 * Any document change can shift a numbered run: inserting, deleting, moving,
 * indenting or converting an item leaves its siblings one off. This filter
 * replans the affected runs after the change and appends a sequential
 * `input.renumber` transaction with minimal digit replacements, so a line
 * keeps its quote chain, indentation, delimiter and task checkbox and only the
 * number itself is rewritten.
 *
 * Runs are scoped by `(quoteDepth, indentColumns)` from the canonical
 * `parseListLine` model, and a line inside a fenced code block, table or
 * frontmatter is skipped.
 */
import { syntaxTree } from "@codemirror/language";
import {
  EditorState,
  Transaction,
  type Extension,
  type Text,
} from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import {
  parseListLine,
  splitQuotePrefix,
  type ParsedListLine,
} from "./block-markers";

/** Marker identity of one sibling run. */
interface RunIdentity {
  quoteDepth: number;
  indentColumns: number;
}

interface SiblingHit {
  lineNo: number;
  parsed: ParsedListLine;
}

interface ChangedRange {
  from: number;
  to: number;
}

interface DigitChange {
  from: number;
  to: number;
  insert: string;
}

type NeighborRole = "sibling" | "skip" | "break";

/** Markdown node names whose contents are off limits for renumbering. */
const EXCLUDED_BLOCKS = new Set([
  "FencedCode",
  "CodeBlock",
  "YAMLFrontMatter",
  "Frontmatter",
  "Table",
]);

const ATX_HEADING = /^#{1,6}[ \t]/;
const FENCE = /^[ \t]{0,3}(?:`{3,}|~{3,})/;

/** Edits whose numbers are the user's or the filter's own, not re-derived. */
const SKIPPED_EVENTS = [
  "input.set",
  "input.renumber",
  "undo",
  "redo",
  "input.type.compose",
];

function isBlankLine(text: string): boolean {
  return splitQuotePrefix(text).body.trim() === "";
}

function isHeadingLine(text: string): boolean {
  return ATX_HEADING.test(splitQuotePrefix(text).body);
}

function isFenceLine(text: string): boolean {
  return FENCE.test(splitQuotePrefix(text).body);
}

function identityOf(parsed: ParsedListLine): RunIdentity {
  return {
    quoteDepth: parsed.quoteDepth,
    indentColumns: parsed.indentColumns,
  };
}

/** True when the line belongs to a block the filter leaves untouched. */
function isInExcludedBlock(state: EditorState, pos: number): boolean {
  const resolved = syntaxTree(state).resolveInner(pos, 1);
  for (let node: SyntaxNode | null = resolved; node; node = node.parent) {
    if (EXCLUDED_BLOCKS.has(node.name)) return true;
  }
  return false;
}

/**
 * How a line relates to the run being scanned: a sibling at the same
 * identity, transparent content to step over, or a boundary that ends the run.
 */
function classifyNeighbor(
  text: string,
  target: RunIdentity,
  tabSize: number,
): NeighborRole {
  const parsed = parseListLine(text, tabSize);
  if (parsed.quoteDepth < target.quoteDepth) return "break";
  if (parsed.quoteDepth > target.quoteDepth) return "skip";
  if (parsed.isThematicBreak || isHeadingLine(text) || isFenceLine(text)) {
    return "break";
  }
  if (parsed.markerKind !== "none") {
    if (parsed.indentColumns < target.indentColumns) return "break";
    if (parsed.indentColumns > target.indentColumns) return "skip";
    return parsed.markerKind === "ordered" ? "sibling" : "break";
  }
  return "skip";
}

/**
 * Nearest ordered sibling above `lineNo` at the same identity. Deeper
 * sub-list items and lazy continuation text are stepped over; a heading,
 * fence, thematic break, shallower item, sibling bullet or a paragraph
 * separated by a blank line ends the run.
 */
function findPreviousSibling(
  doc: Text,
  lineNo: number,
  target: RunIdentity,
  tabSize: number,
): SiblingHit | null {
  let sawBlank = false;
  for (let n = lineNo - 1; n >= 1; n--) {
    const text = doc.line(n).text;
    if (isBlankLine(text)) {
      sawBlank = true;
      continue;
    }
    const role = classifyNeighbor(text, target, tabSize);
    if (role === "break") return null;
    if (role === "sibling") {
      return { lineNo: n, parsed: parseListLine(text, tabSize) };
    }
    if (sawBlank && parseListLine(text, tabSize).markerKind === "none") {
      return null;
    }
  }
  return null;
}

/** Number the enclosing run starts with, walking siblings upwards. */
function runStartNumber(
  doc: Text,
  lineNo: number,
  identity: RunIdentity,
  tabSize: number,
): number | null {
  let currentLine = lineNo;
  const current = parseListLine(doc.line(currentLine).text, tabSize);
  if (current.markerKind !== "ordered" || current.orderedNumber === null) {
    return null;
  }
  let start = current.orderedNumber;
  for (;;) {
    const previous = findPreviousSibling(doc, currentLine, identity, tabSize);
    if (!previous || previous.parsed.orderedNumber === null) return start;
    start = previous.parsed.orderedNumber;
    currentLine = previous.lineNo;
  }
}

function overlapsDigits(
  range: ChangedRange,
  from: number,
  to: number,
): boolean {
  return range.from === range.to
    ? range.from >= from && range.from <= to
    : range.from < to && range.to > from;
}

/**
 * Whether the change explicitly edited this line's ordered marker (typed
 * digits, a new item's marker). A move relocates the whole line, so its range
 * reaches past the marker prefix and is not an authored start number.
 */
function markerAuthored(
  tr: Transaction,
  lineFrom: number,
  parsed: ParsedListLine,
  ranges: readonly ChangedRange[],
  tabSize: number,
): boolean {
  if (parsed.orderedNumber === null) return false;
  const digitsFrom = lineFrom + parsed.markerFrom;
  const digitsTo = digitsFrom + String(parsed.orderedNumber).length;
  const markerTo = lineFrom + parsed.markerTo;
  let touched = false;
  let confinedToMarker = false;
  for (const range of ranges) {
    if (!overlapsDigits(range, digitsFrom, digitsTo)) continue;
    touched = true;
    if (range.from >= lineFrom && range.to <= markerTo) {
      confinedToMarker = true;
    }
  }
  if (!touched || !confinedToMarker) return false;
  const oldLine = tr.startState.doc.lineAt(tr.changes.mapPos(lineFrom, -1));
  const oldParsed = parseListLine(oldLine.text, tabSize);
  if (
    oldParsed.markerKind === "ordered" &&
    oldParsed.orderedNumber === parsed.orderedNumber
  ) {
    return false;
  }
  // A whole line inserted or deleted around the marker is a different item:
  // its number belongs to the run, not to this line's marker.
  return parsed.content === "" || parsed.content === oldParsed.content;
}

function digitsChange(
  lineFrom: number,
  parsed: ParsedListLine,
  current: number,
  next: number,
): DigitChange {
  const from = lineFrom + parsed.markerFrom;
  return {
    from,
    to: from + String(current).length,
    insert: String(next),
  };
}

/**
 * Walks the run downwards from `lineNo`, recording a digit change for every
 * sibling whose number is off. Returns nothing: the caller owns the buffers.
 */
function collectForwardChanges(
  doc: Text,
  lineNo: number,
  target: RunIdentity,
  expectedAfter: number,
  tabSize: number,
  visited: Set<number>,
  changes: DigitChange[],
): void {
  let expected = expectedAfter;
  let sawBlank = false;
  for (let n = lineNo + 1; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    if (isBlankLine(text)) {
      sawBlank = true;
      continue;
    }
    const role = classifyNeighbor(text, target, tabSize);
    if (role === "break") return;
    if (role === "sibling") {
      const parsed = parseListLine(text, tabSize);
      visited.add(n);
      const current = parsed.orderedNumber;
      if (current !== null && current !== expected) {
        changes.push(digitsChange(doc.line(n).from, parsed, current, expected));
      }
      expected += 1;
      sawBlank = false;
      continue;
    }
    if (sawBlank && parseListLine(text, tabSize).markerKind === "none") return;
  }
}

/** Lines touched by a change, plus the sibling right after each range. */
function candidateLines(tr: Transaction): number[] {
  const doc = tr.newDoc;
  const candidates = new Set<number>();
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    const first = doc.lineAt(fromB).number;
    const last = Math.min(doc.lines, doc.lineAt(toB).number + 1);
    for (let n = first; n <= last; n++) candidates.add(n);
  });
  return [...candidates].sort((a, b) => a - b);
}

export const listRenumberExtension: Extension =
  EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged) return tr;
    if (tr.annotation(Transaction.userEvent) === "set") return tr;
    for (const event of SKIPPED_EVENTS) {
      if (tr.isUserEvent(event)) return tr;
    }

    const tabSize = tr.state.tabSize;
    const doc = tr.newDoc;
    const ranges: ChangedRange[] = [];
    tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
      ranges.push({ from: fromB, to: toB });
    });

    const visited = new Set<number>();
    const changes: DigitChange[] = [];

    for (const lineNo of candidateLines(tr)) {
      if (visited.has(lineNo)) continue;
      const line = doc.line(lineNo);
      if (isInExcludedBlock(tr.state, line.from)) continue;
      const parsed = parseListLine(line.text, tabSize);
      const current = parsed.orderedNumber;
      if (parsed.markerKind !== "ordered" || current === null) continue;
      visited.add(lineNo);
      const identity = identityOf(parsed);
      const previous = findPreviousSibling(doc, lineNo, identity, tabSize);

      let expected: number;
      if (previous && previous.parsed.orderedNumber !== null) {
        expected = previous.parsed.orderedNumber + 1;
      } else if (markerAuthored(tr, line.from, parsed, ranges, tabSize)) {
        expected = current;
      } else {
        const oldLineNo = tr.startState.doc.lineAt(
          tr.changes.mapPos(line.from, -1),
        ).number;
        expected =
          runStartNumber(tr.startState.doc, oldLineNo, identity, tabSize) ??
          current;
      }

      if (current !== expected) {
        changes.push(digitsChange(line.from, parsed, current, expected));
      }
      collectForwardChanges(
        doc,
        lineNo,
        identity,
        expected + 1,
        tabSize,
        visited,
        changes,
      );
    }

    if (changes.length === 0) return tr;
    changes.sort((a, b) => a.from - b.from);
    return [tr, { changes, sequential: true, userEvent: "input.renumber" }];
  });
