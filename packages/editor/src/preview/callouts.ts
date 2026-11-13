import { syntaxTree } from "@codemirror/language";
import type { EditorState, Text } from "@codemirror/state";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import { WidgetType, type EditorView } from "@codemirror/view";
import type { DecorationCollector, DecorationContext } from "./types";
import { CALLOUT_ALIASES, CALLOUT_RE } from "./callout-data";
import { CalloutHeaderWidget } from "./callout-header";
import { isCalloutRaw } from "./callout-raw";

/**
 * Callouts are line-decorated live-preview blocks, not a monolithic widget:
 * only the header line is replaced; the body stays real editor lines so every
 * construct (display math, GFM tables, mermaid, embeds, nested lists, nested
 * callouts, query fences) renders through the normal pipeline.
 */

class CalloutFoldedWidget extends WidgetType {
  constructor(private readonly from: number) {
    super();
  }

  eq(other: CalloutFoldedWidget): boolean {
    return other.from === this.from;
  }

  get estimatedHeight(): number {
    return 24;
  }

  toDOM(view?: EditorView): HTMLElement {
    const el = document.createElement("div");
    el.className = "cm-callout-folded";
    el.textContent = "…";
    el.addEventListener("mousedown", (e) => {
      if (!view) return;
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.from } });
      view.focus();
    });
    return el;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function isCallout(node: SyntaxNode, doc: Text): boolean {
  if (node.name !== "Blockquote") return false;
  // Slice from the node start: a nested Blockquote's line still carries the
  // outer `> ` marker, which CALLOUT_RE must not see.
  const line = doc.lineAt(node.from);
  return CALLOUT_RE.test(doc.sliceString(node.from, line.to));
}

/** Direct child blockquotes that are themselves callouts, window-bounded. */
function nestedCallouts(
  node: SyntaxNode,
  doc: Text,
  window: { from: number; to: number },
): { from: number; to: number }[] {
  const ranges: { from: number; to: number }[] = [];
  let child = node.childAfter(window.from) ?? node.firstChild;
  for (; child && child.from <= window.to; child = child.nextSibling) {
    if (isCallout(child, doc)) ranges.push({ from: child.from, to: child.to });
  }
  return ranges;
}

export interface CalloutInfo {
  from: number;
  to: number;
  canonical: string;
}

function calloutInfoAt(
  state: EditorState,
  node: SyntaxNode,
): CalloutInfo | null {
  if (node.name !== "Blockquote") return null;
  const line = state.doc.lineAt(node.from);
  const header = state.doc.sliceString(node.from, line.to);
  const match = CALLOUT_RE.exec(header);
  if (!match) return null;
  return {
    from: node.from,
    to: node.to,
    canonical: CALLOUT_ALIASES[match[1].toLowerCase()] ?? "note",
  };
}

/** The nearest (innermost) callout enclosing `pos`. Used for paint: a nested
 *  callout's lines must carry the nested type's colour. */
export function enclosingCallout(
  state: EditorState,
  pos: number,
): CalloutInfo | null {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1);
  for (; node; node = node.parent) {
    const info = calloutInfoAt(state, node);
    if (info) return info;
  }
  return null;
}

/** The outermost callout enclosing `pos`. Source chrome belongs to the
 *  outermost rendered container: one chip for the whole subtree. */
export function outermostCallout(
  state: EditorState,
  pos: number,
): CalloutInfo | null {
  let found: CalloutInfo | null = null;
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1);
  for (; node; node = node.parent) {
    const info = calloutInfoAt(state, node);
    if (info) found = info;
  }
  return found;
}

/** Root class for a block widget inside a callout (math, table, mermaid …):
 * the callout background must continue across block-level widgets. */
export function calloutWidgetRootClass(
  state: EditorState,
  from: number,
): string | null {
  const callout = enclosingCallout(state, from);
  return callout
    ? `cm-callout-widget cm-callout-${callout.canonical}`
    : null;
}

export interface CalloutHandleResult {
  /** The node is a callout (the handler painted it). */
  callout: boolean;
  /** Folded and the caret is outside: the body is hidden, don't descend. */
  collapsed: boolean;
}

export function handleCalloutNode(
  node: SyntaxNodeRef,
  ctx: DecorationContext,
  collector: DecorationCollector,
): CalloutHandleResult {
  const doc = ctx.state.doc;
  const nodeRef = node.node;
  if (!isCallout(nodeRef, doc)) return { callout: false, collapsed: false };

  const firstLine = doc.lineAt(nodeRef.from);
  const headerText = doc.sliceString(nodeRef.from, firstLine.to);
  const match = CALLOUT_RE.exec(headerText);
  if (!match) return { callout: false, collapsed: false };

  const rawType = match[1];
  const fold = match[2] ?? "";
  const title = match[3] ?? "";
  const canonical = CALLOUT_ALIASES[rawType.toLowerCase()] ?? "note";
  const endLine = doc.lineAt(nodeRef.to);

  // A line is painted by exactly one callout: nested callouts own their lines,
  // so per-type colour never conflicts on a line with two classes.
  const nested = nestedCallouts(nodeRef, doc, ctx.window);
  const startLine = doc.lineAt(Math.max(nodeRef.from, ctx.window.from));
  const stopLine = doc.lineAt(Math.min(nodeRef.to, ctx.window.to));
  const owned: number[] = [];
  for (let ln = startLine.number; ln <= stopLine.number; ln++) {
    const line = doc.line(ln);
    // Overlap, not containment: a nested Blockquote node starts after its
    // line's `> ` marker, so line.from sits before range.from.
    const insideNested = nested.some(
      (range) => line.from <= range.to && line.to >= range.from,
    );
    if (!insideNested) owned.push(line.from);
  }

  const firstOwned = owned[0];
  const lastOwned = owned[owned.length - 1];
  // Rounded caps belong to the callout's real bounds, not to a window slice
  // that happens to start mid-callout.
  const windowHasStart = startLine.number === doc.lineAt(nodeRef.from).number;
  const windowHasEnd = stopLine.number === doc.lineAt(nodeRef.to).number;
  for (const pos of owned) {
    collector.addLineClass(pos, "cm-callout");
    collector.addLineClass(pos, `cm-callout-${canonical}`);
    if (windowHasStart && pos === firstOwned) {
      collector.addLineClass(pos, "cm-callout-first");
    }
    if (windowHasEnd && pos === lastOwned) {
      collector.addLineClass(pos, "cm-callout-last");
    }
  }

  if (isCalloutRaw(ctx.state, nodeRef.from)) {
    for (const pos of owned) collector.addLineClass(pos, "cm-callout-raw");
    // Raw source: stop at the blockquote so inline marks and every nested
    // block widget stay undecked and the markdown text shows verbatim.
    return { callout: true, collapsed: true };
  }

  const caretInHeader =
    ctx.headPos >= firstLine.from && ctx.headPos <= firstLine.to;
  if (
    !caretInHeader &&
    firstLine.from >= ctx.window.from &&
    firstLine.from <= ctx.window.to
  ) {
    collector.addReplace(
      firstLine.from,
      firstLine.to,
      new CalloutHeaderWidget(rawType, title, fold, nodeRef.from),
    );
  }

  const collapsed =
    fold === "-" &&
    endLine.number > firstLine.number &&
    !(ctx.headPos >= nodeRef.from && ctx.headPos <= nodeRef.to);
  if (collapsed) {
    const bodyFrom = doc.line(firstLine.number + 1).from;
    collector.addReplace(
      bodyFrom,
      endLine.to,
      new CalloutFoldedWidget(bodyFrom),
      true,
      true,
    );
  }

  return { callout: true, collapsed };
}
