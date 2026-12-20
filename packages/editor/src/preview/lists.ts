import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { DecorationCollector, DecorationContext } from "./types";
import { revealContextFor } from "./mark-hiding";
import { isRevealed, type RevealRule } from "./reveal-policy";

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


export class ListNumberWidget extends WidgetType {
  constructor(private readonly number: number) {
    super();
  }

  eq(other: ListNumberWidget) {
    return other.number === this.number;
  }

  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-list-number-widget";
    span.textContent = `${this.number}.`;
    return span;
  }

  ignoreEvent() {
    return false;
  }
}


const NUMBER_WIDGETS = Array.from(
  { length: 64 },
  (_, i) => new ListNumberWidget(i),
);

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
      let number = 1;
      let sibling = node.node.parent?.prevSibling;
      while (sibling) {
        if (sibling.name === "ListItem") number++;
        sibling = sibling.prevSibling;
      }
      const widget =
        number < NUMBER_WIDGETS.length
          ? NUMBER_WIDGETS[number]
          : new ListNumberWidget(number);
      collector.addReplace(node.from, markEnd, widget);
    } else {
      collector.addMark(node.from, node.to, "cm-live-list-bullet");
    }
    return true;
  }

  return false;
}
