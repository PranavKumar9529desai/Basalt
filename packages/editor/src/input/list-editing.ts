/**
 * List and blockquote editing owned by Basalt: Enter continues the item (or
 * clears, outdents and exits an empty one), Shift+Enter opens a continuation
 * line aligned to the item text, Backspace removes a whole marker, and Home
 * toggles between the item text and column zero.
 *
 * Every command reads the line through `parseListLine` and resolves the syntax
 * tree at each cursor, so fenced code blocks and tables keep their own key
 * behaviour even with several cursors active.
 */
import { getIndentUnit, syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type SelectionRange,
  type TransactionSpec,
} from "@codemirror/state";
import type { Command, EditorView, KeyBinding } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import {
  buildListMarker,
  indentColumnsOf,
  parseListLine,
} from "./block-markers";

/** Syntax containers whose content owns Enter, Backspace and Home itself. */
const OPAQUE_BLOCKS: Record<string, true> = {
  FencedCode: true,
  CodeBlock: true,
  Table: true,
};

/** True when `pos` sits inside a fenced code block, code block or table. */
function inOpaqueBlock(state: EditorState, pos: number): boolean {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1);
  while (node) {
    if (OPAQUE_BLOCKS[node.name]) return true;
    node = node.parent;
  }
  return false;
}

/** One cursor's replacement: optional changes plus its range afterwards. */
interface RangeEdit {
  changes?: ChangeSpec;
  range: SelectionRange;
}

/**
 * Runs `edit` for every cursor and dispatches the combined transaction when
 * at least one cursor produced an edit. Declined cursors stay untouched.
 */
function runPerRange(
  view: EditorView,
  userEvent: string,
  edit: (state: EditorState, range: SelectionRange) => RangeEdit | null,
): boolean {
  const { state } = view;
  let handled = false;
  const spec = state.changeByRange((range) => {
    const result = edit(state, range);
    if (!result) return { range };
    handled = true;
    return result;
  });
  if (!handled) return false;
  view.dispatch(spec, { userEvent, scrollIntoView: true });
  return true;
}

/** Visual width of `text` from column `start`, tabs advancing to tab stops. */
function visualWidth(text: string, start: number, tabSize: number): number {
  let column = start;
  for (const char of text) {
    column += char === "\t" ? tabSize - (column % tabSize) : 1;
  }
  return column - start;
}

/** Drops one indent level from the end of `indent` (a tab, or up to a unit of spaces). */
function outdentIndent(indent: string, unit: number): string {
  if (indent.endsWith("\t")) return indent.slice(0, -1);
  let spaces = 0;
  while (spaces < unit && indent[indent.length - 1 - spaces] === " ") {
    spaces += 1;
  }
  return indent.slice(0, indent.length - spaces);
}

/** Drops the last blockquote level from a quote prefix (`"> > "` -> `"> "`). */
function outdentQuotePrefix(quotePrefix: string): string {
  const last = quotePrefix.lastIndexOf(">");
  if (last < 0) return quotePrefix;
  let end = last + 1;
  if (quotePrefix[end] === " ") end += 1;
  return quotePrefix.slice(0, last) + quotePrefix.slice(end);
}

/** Enter on one cursor; null leaves the cursor to the default newline. */
function continueEnterForRange(
  state: EditorState,
  range: SelectionRange,
): RangeEdit | null {
  if (inOpaqueBlock(state, range.head)) return null;
  const line = state.doc.lineAt(range.head);
  const parsed = parseListLine(line.text, state.tabSize);
  const col = range.head - line.from;
  if (col < parsed.contentFrom) return null;

  if (parsed.isList && parsed.isEmptyContent) {
    if (parsed.indent.length > 0) {
      const outdented = outdentIndent(parsed.indent, getIndentUnit(state));
      const removed = parsed.indent.length - outdented.length;
      const indentFrom = line.from + parsed.quotePrefix.length;
      return {
        changes: {
          from: indentFrom + outdented.length,
          to: indentFrom + parsed.indent.length,
        },
        range: EditorSelection.cursor(range.head - removed),
      };
    }
    if (parsed.quoteDepth > 0) {
      const from = line.from + parsed.quotePrefix.length;
      return {
        changes: { from, to: line.to },
        range: EditorSelection.cursor(from),
      };
    }
    return {
      changes: { from: line.from, to: line.to },
      range: EditorSelection.cursor(line.from),
    };
  }

  if (!parsed.isList && parsed.quoteDepth > 0) {
    if (parsed.isEmptyContent) {
      const quotePrefix = outdentQuotePrefix(parsed.quotePrefix);
      return {
        changes: { from: line.from, to: line.to, insert: quotePrefix },
        range: EditorSelection.cursor(line.from + quotePrefix.length),
      };
    }
    const insert = `\n${parsed.quotePrefix}`;
    return {
      changes: { from: range.head, insert },
      range: EditorSelection.cursor(range.head + insert.length),
    };
  }

  if (!parsed.isList) return null;

  const nextMarker = buildListMarker(parsed, {
    nextNumber:
      parsed.orderedNumber === null ? undefined : parsed.orderedNumber + 1,
    resetTaskToUnchecked: true,
  });
  // A marker already following the cursor keeps its own numbering: insert a
  // bare continuation and drop a repeated prefix instead of doubling both.
  const remainder = line.text.slice(col);
  const rest = parseListLine(remainder, state.tabSize);
  let insert = `\n${parsed.prefix}${nextMarker}`;
  let strip = 0;
  if (rest.isList) {
    insert = `\n${parsed.prefix}`;
    if (parsed.prefix.length > 0 && remainder.startsWith(parsed.prefix)) {
      strip = parsed.prefix.length;
    }
  }
  return {
    changes:
      strip > 0
        ? { from: range.head, to: range.head + strip, insert }
        : { from: range.head, insert },
    range: EditorSelection.cursor(range.head + insert.length),
  };
}

/**
 * Enter continuation as a transaction spec against `state`, or null when no
 * cursor continues a list or quote. Shared by the keymap command and callers
 * that run it from a shifted state (closing-delimiter Enter) so the whole edit
 * stays one transaction.
 */
export function listContinueEnterSpec(
  state: EditorState,
): TransactionSpec | null {
  const ranges = state.selection.ranges;
  if (ranges.some((range) => !range.empty)) return null;
  const multiple = ranges.length > 1;
  if (
    multiple &&
    ranges.every((range) => continueEnterForRange(state, range) === null)
  ) {
    return null;
  }
  let handled = false;
  const spec = state.changeByRange((range) => {
    const edit = continueEnterForRange(state, range);
    if (edit) {
      handled = true;
      return edit;
    }
    if (!multiple) return { range };
    // CM6 parity: a mixed multi-cursor Enter still splits the plain line or
    // code block instead of being swallowed by the handled cursor's edit.
    handled = true;
    return {
      changes: { from: range.head, insert: "\n" },
      range: EditorSelection.cursor(range.head + 1),
    };
  });
  return handled ? spec : null;
}

/** Enter continues a list item or blockquote; empty items clear, outdent or exit. */
export const listContinueEnter: Command = (view) => {
  const { state } = view;
  if (state.readOnly || view.composing) return false;
  const spec = listContinueEnterSpec(state);
  if (!spec) return false;
  view.dispatch(spec, { userEvent: "input.type", scrollIntoView: true });
  return true;
};

/** Shift+Enter starts a continuation line aligned to the item text column. */
export const listShiftEnter: Command = (view) => {
  const { state } = view;
  if (state.readOnly || view.composing) return false;
  if (state.selection.ranges.some((range) => !range.empty)) return false;
  return runPerRange(view, "input.type", (current, range) => {
    if (inOpaqueBlock(current, range.head)) return null;
    const line = current.doc.lineAt(range.head);
    const parsed = parseListLine(line.text, current.tabSize);
    if (!parsed.isList && parsed.quoteDepth === 0) return null;
    if (range.head - line.from < parsed.contentFrom) return null;
    const marker = parsed.markerText + parsed.taskToken;
    const width = visualWidth(
      marker,
      indentColumnsOf(parsed.prefix, current.tabSize),
      current.tabSize,
    );
    const insert = `\n${parsed.prefix}${" ".repeat(width)}`;
    return {
      changes: { from: range.head, insert },
      range: EditorSelection.cursor(range.head + insert.length),
    };
  });
};

/** Backspace at the item text start removes the marker and task checkbox. */
export const listSmartBackspace: Command = (view) => {
  const { state } = view;
  if (state.readOnly || view.composing) return false;
  if (state.selection.ranges.some((range) => !range.empty)) return false;
  return runPerRange(view, "delete.backward", (current, range) => {
    if (inOpaqueBlock(current, range.head)) return null;
    const line = current.doc.lineAt(range.head);
    const parsed = parseListLine(line.text, current.tabSize);
    if (!parsed.isList || range.head !== line.from + parsed.contentFrom) {
      return null;
    }
    const from = line.from + parsed.markerFrom;
    return {
      changes: { from, to: line.from + parsed.contentFrom },
      range: EditorSelection.cursor(from),
    };
  });
};

/** Where Smart Home sends one range: wrapped start, text start, or column 0. */
function smartHomeTarget(view: EditorView, range: SelectionRange): number {
  const { state } = view;
  const line = state.doc.lineAt(range.head);
  const visualStart = view.moveToLineBoundary(range, false, true);
  if (inOpaqueBlock(state, range.head)) return visualStart.head;
  if (visualStart.head > line.from) {
    return visualStart.head === range.head ? line.from : visualStart.head;
  }
  const parsed = parseListLine(line.text, state.tabSize);
  if (parsed.contentFrom === 0) return visualStart.head;
  const contentPos = line.from + parsed.contentFrom;
  if (range.head === line.from) return contentPos;
  if (range.head > contentPos) return contentPos;
  return line.from;
}

/** Home maps every range to its Smart Home target, optionally keeping anchors. */
function moveHome(view: EditorView, keepAnchor: boolean): boolean {
  const { selection } = view.state;
  const ranges = selection.ranges.map((range) => {
    const target = smartHomeTarget(view, range);
    return keepAnchor
      ? EditorSelection.range(range.anchor, target)
      : EditorSelection.cursor(target);
  });
  view.dispatch({
    selection: EditorSelection.create(ranges, selection.mainIndex),
    userEvent: "select",
    scrollIntoView: true,
  });
  return true;
}

/** Home toggles between the item text start and column zero. */
export const listSmartHome: Command = (view) => moveHome(view, false);

/** Shift+Home moves the head to the Smart Home target, keeping the anchor. */
export const listSmartHomeSelect: Command = (view) => moveHome(view, true);

export const listEditingKeymap: readonly KeyBinding[] = [
  { key: "Enter", run: listContinueEnter, shift: listShiftEnter },
  { key: "Backspace", run: listSmartBackspace },
  { key: "Home", run: listSmartHome, shift: listSmartHomeSelect },
  { mac: "Cmd-ArrowLeft", run: listSmartHome, shift: listSmartHomeSelect },
];
