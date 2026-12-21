import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { DecorationCollector, DecorationContext } from "./types";
import { revealContextFor } from "./mark-hiding";
import { isRevealed, type RevealRule } from "./reveal-policy";
import { parseTaskSignifiers } from "../input/task-signifiers";
import {
  buildTaskSignifierChips,
  checkboxState,
  TaskCheckboxWidget,
} from "../input/task-list";

/** A list marker reveals only for a collapsed caret: a non-empty drag keeps
 *  the rendered bullet or number (ADR-0142). */
const LIST_MARK_REVEAL: RevealRule = {
  granularity: "span",
  selectionMode: "caret-only",
};

export const LISTS_THEME = EditorView.baseTheme({
  ".cm-live-list-bullet": {
    color: "transparent",
    position: "relative",
    display: "inline-flex",
    justifyContent: "center",
    alignItems: "center",
  },
  ".cm-live-list-bullet::after": {
    position: "absolute",
    content: "''",
    pointerEvents: "none",
    borderRadius: "50%",
    width: "0.35em",
    height: "0.35em",
    backgroundColor: "var(--sat-list-bullet-color, var(--sat-text-muted))",
  },
  ".cm-live-list-bullet::selection": {
    backgroundColor: "transparent !important",
  },
  ".cm-live-list-ordered": {
    paddingLeft: "0",
  },
  ".cm-live-list-depth-1": { paddingLeft: "0" },
  ".cm-live-list-depth-2": { paddingLeft: "1.5rem" },
  ".cm-live-list-depth-3": { paddingLeft: "3rem" },
  ".cm-list-number-widget": {
    color: "var(--sat-list-number-color, var(--sat-accent-primary))",
    display: "inline-block",
    minWidth: "1.5em",
    userSelect: "none",
    textAlign: "left",
    paddingRight: "0.4em",
  },
});

/** The ordered-list marker styles the markdown grammar accepts. */
export type ListNumberDelimiter = "." | ")";

export class ListNumberWidget extends WidgetType {
  constructor(
    private readonly number: number,
    private readonly delimiter: ListNumberDelimiter = ".",
  ) {
    super();
  }

  eq(other: ListNumberWidget) {
    return other.number === this.number && other.delimiter === this.delimiter;
  }

  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-list-number-widget";
    span.textContent = `${this.number}${this.delimiter}`;
    return span;
  }

  ignoreEvent() {
    return false;
  }
}

/** Cached widgets for the common 0–63 numbers in both marker styles. */
const NUMBER_WIDGETS: Record<ListNumberDelimiter, ListNumberWidget[]> = {
  ".": Array.from({ length: 64 }, (_, i) => new ListNumberWidget(i, ".")),
  ")": Array.from({ length: 64 }, (_, i) => new ListNumberWidget(i, ")")),
};

function numberWidget(
  number: number,
  delimiter: ListNumberDelimiter,
): ListNumberWidget {
  return (
    NUMBER_WIDGETS[delimiter].at(number) ??
    new ListNumberWidget(number, delimiter)
  );
}

const DEPTH_CLASSES = [
  "cm-live-list-depth-0",
  "cm-live-list-depth-1",
  "cm-live-list-depth-2",
  "cm-live-list-depth-3",
];

function listDepth(node: SyntaxNodeRef): number {
  let depth = 0;
  let cur = node.node.parent;
  while (cur) {
    if (cur.name === "BulletList" || cur.name === "OrderedList") {
      depth++;
      if (depth >= 3) break;
    }
    cur = cur.parent;
  }
  return depth;
}

export function handleListNode(
  node: SyntaxNodeRef,
  ctx: DecorationContext,
  collector: DecorationCollector,
): boolean {
  const name = node.type.name;

  if (name === "ListItem") {
    const doc = ctx.state.doc;
    const itemLine = doc.lineAt(node.from);
    const depth = listDepth(node);
    const depthClass = DEPTH_CLASSES[Math.min(depth, 3)];

    const endLine = doc.lineAt(node.to);
    let line = itemLine;
    while (line.number <= endLine.number) {
      collector.addLineClass(line.from, depthClass);
      if (line.number >= endLine.number || line.to >= doc.length) break;
      line = doc.lineAt(line.to + 1);
    }

    return false;
  }

  if (name === "ListMark") {
    const parent = node.node.parent;
    const isTask = !!(
      parent &&
      (parent.getChild("Task") ||
        parent.getChild("TaskMarker") ||
        node.node.nextSibling?.name === "Task")
    );

    const markEnd =
      node.to < ctx.state.doc.length &&
      ctx.state.doc.sliceString(node.to, node.to + 1) === " "
        ? node.to + 1
        : node.to;

    const parentName = node.node.parent?.parent?.name ?? "";
    const isOrdered = parentName === "OrderedList";

    // A list marker is raw source only when the reveal policy says so (a
    // focused collapsed caret touching it, or a search hit): a background pane
    // keeps the rendered bullet or checkbox.
    const revealed = isRevealed(
      revealContextFor(ctx),
      { from: node.from, to: node.to },
      LIST_MARK_REVEAL,
    );
    if (isOrdered) {
      // The number widget is a block replace and disappears while the raw
      // marker is revealed: record the span so leaving it re-renders the
      // widget (a mapped block set cannot see an omitted decoration).
      collector.addRevealSpan?.(node.from, markEnd, "caret");
    }
    if (revealed) return true;

    if (isTask) {
      // In task lists, the checkbox widget replaces the bullet entirely.
      // Hide the "- " mark when the cursor/selection is not directly touching it.
      collector.addHide(node.from, markEnd);
      return true;
    }

    if (isOrdered) {
      // Render the marker as authored (`5.` stays 5, `2)` keeps the paren):
      // the source number and delimiter are the document's, not the item's
      // position among its siblings.
      const markText = ctx.state.doc.sliceString(node.from, node.to);
      const parsed = /^(\d+)([.)])$/.exec(markText);
      let number: number;
      let delimiter: ListNumberDelimiter;
      if (parsed) {
        number = Number.parseInt(parsed[1], 10);
        delimiter = parsed[2] === ")" ? ")" : ".";
      } else {
        // The grammar slices a complete ordered marker; guard against an
        // unexpected shape anyway.
        number = 1;
        let sibling = node.node.parent?.prevSibling;
        while (sibling) {
          if (sibling.name === "ListItem") number++;
          sibling = sibling.prevSibling;
        }
        delimiter = ".";
      }
      collector.addReplace(node.from, markEnd, numberWidget(number, delimiter));
    } else {
      collector.addMark(node.from, node.to, "cm-live-list-bullet");
    }
    return true;
  }

  return false;
}

/**
 * Task checkbox (`TaskMarker`, `[ ]` / `[x]` / `[/]` / `[?]` / `[-]`) in the
 * single-phase walk.
 *
 * The marker renders as the interactive checkbox unless the reveal policy says
 * its source is showing: a focused collapsed caret touching it, or an active
 * search hit. Reveal is the same rule as the list mark, so `- [ ]` comes back
 * as one editable run. Strikethrough and the signifier chips follow the line
 * independently of reveal.
 */
export function handleTaskMarkerNode(
  node: SyntaxNodeRef,
  ctx: DecorationContext,
  collector: DecorationCollector,
): boolean {
  if (node.type.name !== "TaskMarker") return false;

  const doc = ctx.state.doc;
  const line = doc.lineAt(node.from);
  const marker = doc.sliceString(node.from, node.to);
  const signifiers = parseTaskSignifiers(line.text);

  // Recorded whether or not the widget is emitted: the block cache compares
  // this span on selection changes, so leaving a revealed marker re-renders
  // the checkbox (a mapped set cannot see an omitted decoration).
  collector.addRevealSpan?.(node.from, node.to, "caret");
  const revealed = isRevealed(
    revealContextFor(ctx),
    { from: node.from, to: node.to },
    LIST_MARK_REVEAL,
  );
  if (!revealed && !collector.inlineOnly) {
    // A single-line inline widget replace: `block` stays false so the marker
    // reads as a checkbox in the text flow, not as its own line. The inline
    // tier emits no block widgets, so it skips constructing this one.
    collector.addReplace(
      node.from,
      node.to,
      new TaskCheckboxWidget(node.from, node.to, marker, signifiers),
    );
  }

  // Done and cancelled render as struck-through (Obsidian parity).
  if (checkboxState(marker[1] ?? " ").struckThrough && node.to < line.to) {
    collector.addMark(node.to, line.to, "cm-task-done");
  }

  // Inline chips (dates, tags) at end of line. The inline tier has no block
  // widgets and the chips are pure trailing presentation, so skip the build.
  if (signifiers && !collector.inlineOnly) {
    const chips = buildTaskSignifierChips(signifiers);
    if (chips) collector.addPoint?.(line.to, chips);
  }

  return true;
}
