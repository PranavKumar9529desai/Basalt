import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { DecorationCollector, DecorationContext } from "./types";
import { isSelectionTouchingSpan } from "./mark-hiding";

const BULLET_GLYPHS = ["•", "•", "•"];

export const LISTS_THEME = EditorView.baseTheme({
  ".cm-live-list-bullet": {
    paddingLeft: "0",
  },
  ".cm-live-list-ordered": {
    paddingLeft: "0",
  },
  ".cm-live-list-depth-1": { paddingLeft: "0" },
  ".cm-live-list-depth-2": { paddingLeft: "1.5rem" },
  ".cm-live-list-depth-3": { paddingLeft: "3rem" },
  ".cm-list-bullet-widget": {
    color: "var(--sat-list-bullet-color, var(--sat-text-muted))",
    display: "inline-block",
    width: "1.25em",
    userSelect: "none",
  },
  ".cm-list-number-widget": {
    color: "var(--sat-list-number-color, var(--sat-accent-primary))",
    display: "inline-block",
    minWidth: "1.5em",
    userSelect: "none",
    textAlign: "left",
    paddingRight: "0.4em",
  },
});

export class ListBulletWidget extends WidgetType {
  constructor(private readonly depth: number) {
    super();
  }

  eq(other: ListBulletWidget) {
    return other.depth === this.depth;
  }

  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-list-bullet-widget";
    span.textContent = BULLET_GLYPHS[this.depth % BULLET_GLYPHS.length];
    return span;
  }

  ignoreEvent() {
    return false;
  }
}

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

const BULLET_WIDGETS = [
  new ListBulletWidget(0),
  new ListBulletWidget(1),
  new ListBulletWidget(2),
  new ListBulletWidget(3),
];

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

    if (isTask) {
      // In task lists, the checkbox widget replaces the bullet entirely.
      // Hide the "- " mark unless the cursor/selection is directly touching it.
      const isTouching = isSelectionTouchingSpan(node.from, markEnd, ctx);
      if (!isTouching) {
        collector.addMark(node.from, markEnd, "cm-live-hide");
      }
      return true;
    }

    const onActiveLine = ctx.activeLine
      ? node.from >= ctx.activeLine.from && node.to <= ctx.activeLine.to
      : false;

    if (!onActiveLine) {
      const parentName = node.node.parent?.parent?.name ?? "";
      const isOrdered = parentName === "OrderedList";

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
        const depth = listDepth(node);
        const widget = BULLET_WIDGETS[Math.min(depth, 3)];
        collector.addReplace(node.from, markEnd, widget);
      }
    }

    return true;
  }

  return false;
}
