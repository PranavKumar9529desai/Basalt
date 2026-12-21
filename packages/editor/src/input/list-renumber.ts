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

/** One scanned line, classified and parsed once. */
interface ClassifiedNeighbor {
  role: NeighborRole;
  parsed: ParsedListLine;
}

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
): ClassifiedNeighbor {
  const parsed = parseListLine(text, tabSize);
  if (parsed.quoteDepth < target.quoteDepth) return { role: "break", parsed };
  if (parsed.quoteDepth > target.quoteDepth) return { role: "skip", parsed };
  if (parsed.isThematicBreak || isHeadingLine(text) || isFenceLine(text)) {
    return { role: "break", parsed };
  }
  if (parsed.markerKind !== "none") {
    if (parsed.indentColumns < target.indentColumns) {
      return { role: "break", parsed };
    }
    if (parsed.indentColumns > target.indentColumns) {
      return { role: "skip", parsed };
    }
    return {
      role: parsed.markerKind === "ordered" ? "sibling" : "break",
      parsed,
    };
  }
  return { role: "skip", parsed };
}

/**
 * Nearest ordered sibling above `lineNo` at the same identity. Deeper
 * sub-list items and lazy continuation text are stepped over; a heading,
 * fence, thematic break, shallower item, sibling bullet or a paragraph
 * separated by a blank line ends the run.
 */
function findPreviousSibling(
  state: EditorState,
  lineNo: number,
  target: RunIdentity,
  tabSize: number,
): SiblingHit | null {
  const doc = state.doc;
  let sawBlank = false;
  for (let n = lineNo - 1; n >= 1; n--) {
    const line = doc.line(n);
    if (isBlankLine(line.text)) {
      sawBlank = true;
      continue;
    }
    const { role, parsed } = classifyNeighbor(line.text, target, tabSize);
    // Code, table and frontmatter content is not part of any list run.
    if (isInExcludedBlock(state, line.from + parsed.markerFrom)) continue;
    if (role === "break") return null;
    if (role === "sibling") return { lineNo: n, parsed };
    if (sawBlank && parsed.markerKind === "none") return null;
  }
  return null;
}

/** Number the enclosing run starts with, walking siblings upwards. */
function runStartNumber(
  state: EditorState,
  lineNo: number,
  identity: RunIdentity,
  tabSize: number,
): number | null {
  let currentLine = lineNo;
  const current = parseListLine(state.doc.line(currentLine).text, tabSize);
  if (current.markerKind !== "ordered" || current.orderedNumber === null) {
    return null;
  }
  let start = current.orderedNumber;
  for (;;) {
    const previous = findPreviousSibling(state, currentLine, identity, tabSize);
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

/** Length of the digit run in an ordered marker (`"05. "` -> 2). */
function markerDigitSpan(parsed: ParsedListLine): number {
  return Math.max(0, parsed.markerText.search(/[.)]/));
}

/**
 * Whether the change explicitly edited this line's ordered marker (typed
 * digits, a new item's marker). A move relocates the whole line, so its range
 * reaches past the marker prefix and is not an authored start number.
 */
function markerAuthored(
  parsed: ParsedListLine,
  oldParsed: ParsedListLine,
  lineFrom: number,
  ranges: readonly ChangedRange[],
): boolean {
  if (parsed.orderedNumber === null) return false;
  const digitsFrom = lineFrom + parsed.markerFrom;
  const digitsTo = digitsFrom + markerDigitSpan(parsed);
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
  next: number,
): DigitChange {
  const from = lineFrom + parsed.markerFrom;
  return {
    from,
    to: from + markerDigitSpan(parsed),
    insert: String(next),
  };
}

/**
 * Walks the run downwards from `lineNo`, recording a digit change for every
 * sibling whose number is off. Returns nothing: the caller owns the buffers.
 */
function collectForwardChanges(
  state: EditorState,
  lineNo: number,
  target: RunIdentity,
  expectedAfter: number,
  tabSize: number,
  visited: Set<number>,
  changes: DigitChange[],
): void {
  const doc = state.doc;
  let expected = expectedAfter;
  let sawBlank = false;
  for (let n = lineNo + 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    if (isBlankLine(line.text)) {
      sawBlank = true;
      continue;
    }
    const { role, parsed } = classifyNeighbor(line.text, target, tabSize);
    if (isInExcludedBlock(state, line.from + parsed.markerFrom)) continue;
    if (role === "break") return;
    if (role === "sibling") {
      visited.add(n);
      const current = parsed.orderedNumber;
      if (current !== null && current !== expected) {
        changes.push(digitsChange(line.from, parsed, expected));
      }
      expected += 1;
      sawBlank = false;
      continue;
    }
    if (sawBlank && parsed.markerKind === "none") return;
  }
}

/**
 * Lines touched by a change, plus the first ordered item downstream of a
 * touched line that is no longer one. A deleted item, a stripped marker or a
 * line toggled to a bullet still shifts the run below it, so the scan steps
 * over blank lines and nested subtrees to seed that item.
 */
function candidateLines(tr: Transaction): number[] {
  const doc = tr.newDoc;
  const tabSize = tr.state.tabSize;
  const candidates = new Set<number>();
  const seeds: number[] = [];
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    const first = doc.lineAt(fromB).number;
    const last = Math.min(doc.lines, doc.lineAt(toB).number + 1);
    for (let n = first; n <= last; n++) candidates.add(n);
    seeds.push(first);
  });
  for (const lineNo of new Set(seeds)) {
    const startText = doc.line(lineNo).text;
    const start = parseListLine(startText, tabSize);
    if (start.markerKind === "ordered") continue;
    // A plain paragraph touching the change is not a list boundary: the
    // scan stops at its blank line instead of seeding a run beyond it.
    const adjacentOnly =
      start.markerKind === "none" && !isBlankLine(startText);
    const identity = identityOf(start);
    for (let n = lineNo + 1; n <= doc.lines; n++) {
      const line = doc.line(n);
      if (isBlankLine(line.text)) {
        if (adjacentOnly) break;
        continue;
      }
      const parsed = parseListLine(line.text, tabSize);
      if (isHeadingLine(line.text) || isFenceLine(line.text)) break;
      if (parsed.isThematicBreak) break;
      if (parsed.quoteDepth < identity.quoteDepth) break;
      if (parsed.markerKind === "ordered") {
        if (
          parsed.quoteDepth === identity.quoteDepth &&
          parsed.indentColumns <= identity.indentColumns
        ) {
          candidates.add(n);
        }
        break;
      }
      if (
        parsed.markerKind === "none" &&
        parsed.quoteDepth <= identity.quoteDepth &&
        parsed.indentColumns <= identity.indentColumns
      ) {
        break;
      }
    }
  }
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
    // `line.from` is an offset in the new document, so ask the inverted
    // change set where that position lived before the edit.
    const inverted = tr.changes.invert(tr.startState.doc);

    const visited = new Set<number>();
    const changes: DigitChange[] = [];

    for (const lineNo of candidateLines(tr)) {
      if (visited.has(lineNo)) continue;
      const line = doc.line(lineNo);
      const parsed = parseListLine(line.text, tabSize);
      const current = parsed.orderedNumber;
      if (parsed.markerKind !== "ordered" || current === null) continue;
      if (isInExcludedBlock(tr.state, line.from + parsed.markerFrom)) continue;
      visited.add(lineNo);
      const identity = identityOf(parsed);
      const previous = findPreviousSibling(tr.state, lineNo, identity, tabSize);
      const oldLine = tr.startState.doc.lineAt(inverted.mapPos(line.from, -1));
      const oldParsed = parseListLine(oldLine.text, tabSize);

      let expected: number;
      if (previous && previous.parsed.orderedNumber !== null) {
        expected = previous.parsed.orderedNumber + 1;
      } else if (markerAuthored(parsed, oldParsed, line.from, ranges)) {
        expected = current;
      } else if (
        oldParsed.markerKind !== "none" &&
        (oldParsed.quoteDepth !== identity.quoteDepth ||
          oldParsed.indentColumns !== identity.indentColumns)
      ) {
        // The item moved into a different run (indent or quote level): a
        // freshly opened sublist starts at 1, not at its old outer number.
        expected = 1;
      } else {
        expected =
          runStartNumber(tr.startState, oldLine.number, identity, tabSize) ??
          current;
      }

      if (current !== expected) {
        changes.push(digitsChange(line.from, parsed, expected));
      }
      collectForwardChanges(
        tr.state,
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
