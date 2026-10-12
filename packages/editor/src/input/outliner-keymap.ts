import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { EditorView, type KeyBinding } from "@codemirror/view";
import type { SyntaxNode, Tree } from "@lezer/common";
import { dedentSubtree, indentSubtree } from "./outliner-mutations";

// ---------------------------------------------------------------------------
// Outliner keymap — list context operations (obsidian-outliner parity):
//   Tab / Shift-Tab         indent / dedent the item plus its subtree
//   Mod-Shift-ArrowUp/Down  move the item with its subtree past a sibling
//   Mod-Enter               flip a task checkbox between " " and "x"
//
// Every command runs only when the cursor's line intersects the relevant
// node and returns false otherwise, so off-list Tab (indentWithTab),
// Mod-Enter (insertBlankLine) and the rest of the keymap stack still apply.
// Indent/dedent additionally fall back to textual list parsing when the tree
// has no ListItem (an indented top-level item parses as code), preserving the
// indent-then-dedent round-trip.
// ---------------------------------------------------------------------------

/** Innermost node of `name` whose range intersects the cursor's line. */
function nodeIntersectingLine(
  tree: Tree,
  name: string,
  line: { from: number; to: number },
): SyntaxNode | null {
  let found: SyntaxNode | null = null;
  // Pre-order visit: the last intersecting node entered is the innermost.
  tree.iterate({
    enter: (n) => {
      if (n.name === name && n.from <= line.to && n.to >= line.from) {
        found = n.node;
      }
    },
  });
  return found;
}

/** Innermost ListItem the cursor's line belongs to, or null. */
function listItemAt(state: EditorState, pos: number): SyntaxNode | null {
  return nodeIntersectingLine(
    syntaxTree(state),
    "ListItem",
    state.doc.lineAt(pos),
  );
}

/** Line-aligned [from, to] covering the item's whole subtree. */
function subtreeBounds(
  state: EditorState,
  item: SyntaxNode,
): { from: number; to: number } {
  const from = state.doc.lineAt(item.from).from;
  const to = state.doc.lineAt(Math.max(item.from, item.to - 1)).to;
  return { from, to };
}

/** Resolve the cursor item's line-aligned block. Tree ListItem first; when the
 * tree has none — e.g. a top-level item indented 4 spaces is an indented code
 * block — fall back to textual list parsing so indent/dedent round-trips.
 * Returns null off-list or inside fenced code. */
function itemBlock(
  state: EditorState,
  pos: number,
): { from: number; to: number } | null {
  const item = listItemAt(state, pos);
  if (item) return subtreeBounds(state, item);

  // Fenced code lines never belong to a list; indented code blocks are
  // indistinguishable from indented list lines, and the round-trip needs them.
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1);
  while (node) {
    if (node.name === "FencedCode") return null;
    node = node.parent;
  }

  const line = state.doc.lineAt(pos);
  return parseListItem(line.text)
    ? getListSubtreeRange(state.doc, line.number)
    : null;
}

/** Text-level list-item check: marker + space, excluding thematic breaks. */
const LIST_ITEM_RE = /^([ \t]*)([-*+]|\d+[.)])(?:([ \t]+)(.*)|$)/;
const THEMATIC_BREAK_RE = /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

function parseListItem(lineText: string): boolean {
  if (!LIST_ITEM_RE.test(lineText)) return false;
  return !THEMATIC_BREAK_RE.test(lineText);
}

/** Visual indent width of a leading whitespace run (tabs = next stop of 4). */
function indentWidth(indent: string): number {
  let width = 0;
  for (const ch of indent) width += ch === "\t" ? 4 - (width % 4) : 1;
  return width;
}

/** Is the next non-blank line after `n` indented deeper than `width`? */
function nextNonBlankIsDeeper(
  doc: EditorState["doc"],
  n: number,
  width: number,
): boolean {
  for (let k = n + 1; k <= doc.lines; k++) {
    const text = doc.line(k).text;
    if (text.trim() === "") continue;
    return indentWidth(text.match(/^[ \t]*/)?.[0] ?? "") > width;
  }
  return false;
}

/** Line-aligned block of the item at startLine plus its indented descendants. */
function getListSubtreeRange(
  doc: EditorState["doc"],
  startLine: number,
): { from: number; to: number } | null {
  const rootIndent = doc.line(startLine).text.match(/^[ \t]*/)?.[0] ?? "";
  const width = indentWidth(rootIndent);
  let endLine = startLine;
  for (let n = startLine + 1; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    if (text.trim() !== "") {
      if (indentWidth(text.match(/^[ \t]*/)?.[0] ?? "") <= width) break;
    } else if (!nextNonBlankIsDeeper(doc, n, width)) {
      break;
    }
    endLine = n;
  }
  return { from: doc.line(startLine).from, to: doc.line(endLine).to };
}

/** Direct ListItem children of the item's parent list, in document order. */
function siblingsOf(item: SyntaxNode): SyntaxNode[] {
  const list = item.parent;
  if (!list || (list.name !== "BulletList" && list.name !== "OrderedList")) {
    return [];
  }
  const items: SyntaxNode[] = [];
  const cursor = list.cursor();
  if (cursor.firstChild()) {
    do {
      if (cursor.node.name === "ListItem") items.push(cursor.node);
    } while (cursor.nextSibling());
  }
  return items;
}

/** The cursor's list item with its adjacent siblings; null off-list. */
function cursorItemWithNeighbors(state: EditorState): {
  item: SyntaxNode;
  prev: SyntaxNode | null;
  next: SyntaxNode | null;
} | null {
  const item = listItemAt(state, state.selection.main.head);
  if (!item) return null;
  const siblings = siblingsOf(item);
  const idx = siblings.findIndex(
    (s) => s.from === item.from && s.to === item.to,
  );
  if (idx < 0) return null;
  return {
    item,
    prev: idx > 0 ? siblings[idx - 1] : null,
    next: idx < siblings.length - 1 ? siblings[idx + 1] : null,
  };
}

function indentItem(view: EditorView): boolean {
  const { state } = view;
  const block = itemBlock(state, state.selection.main.head);
  if (!block) return false;
  const text = indentSubtree(state.doc.sliceString(block.from, block.to));
  if (text === null) return false;
  view.dispatch({
    changes: { from: block.from, to: block.to, insert: text },
  });
  return true;
}

function dedentItem(view: EditorView): boolean {
  const { state } = view;
  const block = itemBlock(state, state.selection.main.head);
  if (!block) return false;
  const text = dedentSubtree(state.doc.sliceString(block.from, block.to));
  if (text === null) return false;
  view.dispatch({
    changes: { from: block.from, to: block.to, insert: text },
  });
  return true;
}

/** Swap two sibling item blocks (subtrees included), keeping the cursor on
 * the same character of the moved item. */
function swapItemBlocks(
  view: EditorView,
  item: SyntaxNode,
  other: SyntaxNode,
): boolean {
  const { state } = view;
  const head = state.selection.main.head;
  const a = subtreeBounds(state, item);
  const b = subtreeBounds(state, other);
  const aText = state.doc.sliceString(a.from, a.to);
  const bText = state.doc.sliceString(b.from, b.to);
  const otherFirst = other.from < item.from;
  const sep = state.doc.sliceString(
    otherFirst ? b.to : a.to,
    otherFirst ? a.from : b.from,
  );
  const insert = otherFirst
    ? `${aText}${sep}${bText}`
    : `${bText}${sep}${aText}`;
  const from = otherFirst ? b.from : a.from;
  const to = otherFirst ? a.to : b.to;
  const offset = head - a.from;
  const anchor = otherFirst
    ? b.from + offset
    : a.from + bText.length + sep.length + offset;
  view.dispatch({ changes: { from, to, insert }, selection: { anchor } });
  return true;
}

/** Mod-Shift-ArrowUp — move the item up past its previous sibling. */
function moveItemUp(view: EditorView): boolean {
  const ctx = cursorItemWithNeighbors(view.state);
  if (!ctx || !ctx.prev) return false;
  return swapItemBlocks(view, ctx.item, ctx.prev);
}

/** Mod-Shift-ArrowDown — move the item down past its next sibling. */
function moveItemDown(view: EditorView): boolean {
  const ctx = cursorItemWithNeighbors(view.state);
  if (!ctx || !ctx.next) return false;
  return swapItemBlocks(view, ctx.item, ctx.next);
}

function toggleTaskCheckbox(view: EditorView): boolean {
  const { state } = view;
  const line = state.doc.lineAt(state.selection.main.head);
  // TaskMarker ("[x]") only exists inside ListItems, so it doubles as the
  // list guard; code blocks and plain text never carry one.
  const marker = nodeIntersectingLine(syntaxTree(state), "TaskMarker", line);
  if (!marker) return false;
  const from = marker.from + 1;
  const char = state.doc.sliceString(from, marker.to - 1);
  view.dispatch({
    changes: { from, to: marker.to - 1, insert: char === "x" ? " " : "x" },
  });
  return true;
}

export const outlinerKeymap: KeyBinding[] = [
  { key: "Tab", run: indentItem, shift: dedentItem },
  { key: "Mod-Shift-ArrowUp", run: moveItemUp },
  { key: "Mod-Shift-ArrowDown", run: moveItemDown },
  { key: "Alt-ArrowUp", run: moveItemUp },
  { key: "Alt-ArrowDown", run: moveItemDown },
  { key: "Mod-Enter", run: toggleTaskCheckbox },
];
