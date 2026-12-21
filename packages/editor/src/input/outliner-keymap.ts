import { indentUnit, syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
} from "@codemirror/state";
import { EditorView, type KeyBinding } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { parseListLine } from "./block-markers";
import {
  planDedentLine,
  planIndentLine,
  subtreeEndLine,
  type LineEdit,
} from "./outliner-mutations";
import {
  statusFromCheckboxChar,
  statusToCheckboxChar,
} from "./task-signifier-schema";

// Outliner keymap — list context operations (obsidian-outliner parity):
// Tab/Shift-Tab indent/dedent the item plus its subtree, Mod-Shift-Arrow and
// Alt-Arrow move the item with its subtree past a sibling, and Mod-Enter flips
// a task checkbox.
//
// Every command decides from the cursor's own lines: the syntax tree is
// resolved locally at the cursor instead of being parsed to the end of the
// document, and list structure comes from the canonical `parseListLine`.
// Off-list keys return false, so indentWithTab, insertBlankLine and the rest
// of the keymap stack still apply.

/** Nodes that own indentation themselves: code keeps code indentation and
 * tables keep cell navigation. Checked before any list logic, so a fence
 * nested under a list item is not mistaken for the list's text. */
const PROTECTED_NODES: ReadonlySet<string> = new Set(["FencedCode", "Table"]);

/** Nodes whose content is not task text; the task commands ignore them. */
const TASK_EXCLUDED_NODES: ReadonlySet<string> = new Set([
  "FencedCode",
  "CodeBlock",
  "Table",
]);

/** Is `pos` inside a node named in `names`? */
function insideNode(
  state: EditorState,
  pos: number,
  names: ReadonlySet<string>,
): boolean {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1);
  while (node) {
    if (names.has(node.name)) return true;
    node = node.parent;
  }
  return false;
}

/** Offset where a line's own content starts: past the quote chain and indent,
 * clamped to the line. Resolving there instead of at column 0 catches
 * indented and quoted fences and tables too. */
function contentStart(state: EditorState, lineNumber: number): number {
  const line = state.doc.line(lineNumber);
  const parsed = parseListLine(line.text, state.tabSize);
  return Math.min(line.from + parsed.prefixLength, line.to);
}

/** Does the line's content sit inside one of `names`? */
function lineInside(
  state: EditorState,
  lineNumber: number,
  names: ReadonlySet<string>,
): boolean {
  return insideNode(state, contentStart(state, lineNumber), names);
}

/** Unique 1-based line numbers every selection range covers. A non-empty
 * range that ends exactly at a line start does not touch that line. */
function touchedLines(state: EditorState): number[] {
  const numbers = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const lastLine = state.doc.lineAt(range.to);
    for (let n = first; n <= lastLine.number; n++) {
      if (n === lastLine.number && n !== first && range.to === lastLine.from) {
        continue;
      }
      numbers.add(n);
    }
  }
  return [...numbers].sort((a, b) => a - b);
}

function lineEditFor(
  state: EditorState,
  lineNumber: number,
  indentUnit: string,
  dedent: boolean,
): ChangeSpec | null {
  const line = state.doc.line(lineNumber);
  const edit: LineEdit | null = dedent
    ? planDedentLine(line.text, indentUnit, state.tabSize)
    : planIndentLine(line.text, indentUnit, state.tabSize);
  if (!edit) return null;
  return {
    from: line.from + edit.from,
    to: line.from + edit.to,
    insert: edit.insert,
  };
}

/** Dispatch `changes` with every selection range mapped through them, keeping
 * each endpoint at its relative offset (assoc 1) instead of collapsing it. */
function dispatchMapped(
  view: EditorView,
  changes: ChangeSpec[],
  userEvent: string,
): void {
  const { state } = view;
  const changeSet = state.changes(changes);
  view.dispatch({
    changes: changeSet,
    selection: state.selection.map(changeSet, 1),
    userEvent,
  });
}

/** Tab (indent) / Shift-Tab (dedent) in a list.
 *
 * A single collapsed cursor on a list item edits the item's whole subtree. Any
 * other selection edits exactly the lines it touches, provided at least one is
 * a list item. Code and tables decline so their own bindings keep working. */
function indentCommand(view: EditorView, dedent: boolean): boolean {
  const { state } = view;
  if (state.readOnly || view.composing) return false;
  const unit = state.facet(indentUnit);
  const singleCursor =
    state.selection.ranges.length === 1 && state.selection.main.empty;

  let lines: number[];
  if (singleCursor) {
    const line = state.doc.lineAt(state.selection.main.head);
    if (lineInside(state, line.number, PROTECTED_NODES)) return false;
    if (!parseListLine(line.text, state.tabSize).isList) return false;
    const end = subtreeEndLine(state.doc, line.number, state.tabSize);
    lines = [];
    for (let n = line.number; n <= end; n++) lines.push(n);
  } else {
    lines = touchedLines(state);
    if (lines.length === 0) return false;
    if (lines.some((n) => lineInside(state, n, PROTECTED_NODES))) {
      return false;
    }
    const hasListItem = lines.some(
      (n) => parseListLine(state.doc.line(n).text, state.tabSize).isList,
    );
    if (!hasListItem) return false;
  }

  const changes: ChangeSpec[] = [];
  for (const lineNumber of lines) {
    const change = lineEditFor(state, lineNumber, unit, dedent);
    if (change) changes.push(change);
  }
  if (changes.length === 0) return false;

  dispatchMapped(view, changes, dedent ? "delete.dedent" : "input.indent");
  return true;
}

/** First and last lines of the main selection's item block, or null when the
 * selection does not sit on same-level list items. */
function selectedBlockLines(
  state: EditorState,
): { first: number; last: number } | null {
  const sel = state.selection.main;
  const first = state.doc.lineAt(sel.from).number;
  const last = sel.empty
    ? first
    : state.doc.lineAt(Math.max(sel.from, sel.to - 1)).number;
  const a = parseListLine(state.doc.line(first).text, state.tabSize);
  const b = parseListLine(state.doc.line(last).text, state.tabSize);
  if (!a.isList || !b.isList) return null;
  if (a.quoteDepth !== b.quoteDepth || a.indentColumns !== b.indentColumns) {
    return null;
  }
  if (
    lineInside(state, first, PROTECTED_NODES) ||
    lineInside(state, last, PROTECTED_NODES)
  ) {
    return null;
  }
  return { first, last };
}

/** Adjacent sibling item line in `direction`, scanning line by line: deeper
 * lines are descendants, a shallower line leaves the list, and a same-level
 * item is the sibling. */
function siblingLine(
  state: EditorState,
  first: number,
  last: number,
  direction: -1 | 1,
): number | null {
  const rootLine = direction < 0 ? first : last;
  const root = parseListLine(state.doc.line(rootLine).text, state.tabSize);
  for (
    let n = direction < 0 ? first - 1 : last + 1;
    n >= 1 && n <= state.doc.lines;
    n += direction
  ) {
    const text = state.doc.line(n).text;
    if (text.trim() === "") continue;
    const parsed = parseListLine(text, state.tabSize);
    // A quote-only line at the root's depth is a blank line, not a boundary.
    if (
      parsed.quoteDepth === root.quoteDepth &&
      !parsed.isList &&
      parsed.isEmptyContent
    ) {
      continue;
    }
    if (parsed.quoteDepth !== root.quoteDepth) return null;
    if (parsed.indentColumns < root.indentColumns) return null;
    if (parsed.indentColumns > root.indentColumns) continue;
    if (parsed.isList) return n;
    // A same-level non-item line is a lazy continuation, not a sibling.
    return null;
  }
  return null;
}

/** Move the selected item block past its previous/next sibling, keeping every
 * selection endpoint at its relative offset inside the block it covered. */
function moveItem(view: EditorView, direction: -1 | 1): boolean {
  const { state } = view;
  if (state.readOnly || view.composing) return false;
  const block = selectedBlockLines(state);
  if (!block) return false;
  const sibling = siblingLine(state, block.first, block.last, direction);
  if (sibling === null) return false;

  const aFrom = state.doc.line(block.first).from;
  const aTo = state.doc.line(
    subtreeEndLine(state.doc, block.last, state.tabSize),
  ).to;
  const bFrom = state.doc.line(sibling).from;
  const bTo = state.doc.line(
    subtreeEndLine(state.doc, sibling, state.tabSize),
  ).to;
  if (bFrom >= aFrom && bTo <= aTo) return false;

  const aText = state.doc.sliceString(aFrom, aTo);
  const bText = state.doc.sliceString(bFrom, bTo);
  const otherFirst = bFrom < aFrom;
  const sep = state.doc.sliceString(
    otherFirst ? bTo : aTo,
    otherFirst ? aFrom : bFrom,
  );
  const insert = otherFirst
    ? `${aText}${sep}${bText}`
    : `${bText}${sep}${aText}`;
  const from = otherFirst ? bFrom : aFrom;
  const to = otherFirst ? aTo : bTo;

  const aShift = otherFirst ? bFrom : aFrom + bText.length + sep.length;
  const bShift = otherFirst ? bFrom + aText.length + sep.length : aFrom;
  const mapPos = (pos: number): number => {
    if (pos >= aFrom && pos <= aTo) return aShift + (pos - aFrom);
    if (pos >= bFrom && pos <= bTo) return bShift + (pos - bFrom);
    if (otherFirst && pos > bTo && pos < aFrom) {
      return bFrom + aText.length + (pos - bTo);
    }
    if (!otherFirst && pos > aTo && pos < bFrom) {
      return aFrom + bText.length + (pos - aTo);
    }
    return pos;
  };
  const ranges = state.selection.ranges.map((range) =>
    EditorSelection.range(mapPos(range.anchor), mapPos(range.head)),
  );
  view.dispatch({
    changes: { from, to, insert },
    selection: EditorSelection.create(ranges, state.selection.mainIndex),
    userEvent: "move.line",
  });
  return true;
}

function moveItemUp(view: EditorView): boolean {
  return moveItem(view, -1);
}

function moveItemDown(view: EditorView): boolean {
  return moveItem(view, 1);
}

/** Mod-Enter and the desktop task commands — flip task checkboxes on the
 * cursor line or every selected line, one edit per line, skipping code and
 * tables. Done and cancelled clear to todo; every other status, including
 * custom signifiers, becomes done. */
export function toggleTaskCheckbox(view: EditorView): boolean {
  const { state } = view;
  if (state.readOnly || view.composing) return false;
  const changes: ChangeSpec[] = [];
  for (const lineNumber of touchedLines(state)) {
    const line = state.doc.line(lineNumber);
    if (lineInside(state, lineNumber, PROTECTED_NODES)) continue;
    const parsed = parseListLine(line.text, state.tabSize);
    if (parsed.taskChar === null) continue;
    const status = statusFromCheckboxChar(parsed.taskChar);
    const next = status === "done" || status === "cancelled" ? "todo" : "done";
    const from = line.from + parsed.markerFrom + parsed.markerText.length + 1;
    changes.push({
      from,
      to: from + 1,
      insert: statusToCheckboxChar(next),
    });
  }
  if (changes.length === 0) return false;
  dispatchMapped(view, changes, "input");
  return true;
}

/** Does any line touched by the selection hold a task checkbox outside code
 * and tables? The availability guard for the task commands. */
export function hasTaskInSelection(state: EditorState): boolean {
  return touchedLines(state).some((lineNumber) => {
    if (lineInside(state, lineNumber, TASK_EXCLUDED_NODES)) return false;
    return parseListLine(state.doc.line(lineNumber).text, state.tabSize).isTask;
  });
}

export const outlinerKeymap: KeyBinding[] = [
  {
    key: "Tab",
    run: (view) => indentCommand(view, false),
    shift: (view) => indentCommand(view, true),
  },
  { key: "Mod-Shift-ArrowUp", run: moveItemUp },
  { key: "Mod-Shift-ArrowDown", run: moveItemDown },
  { key: "Alt-ArrowUp", run: moveItemUp },
  { key: "Alt-ArrowDown", run: moveItemDown },
  { key: "Mod-Enter", run: toggleTaskCheckbox },
];
