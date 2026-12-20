import { syntaxTree } from "@codemirror/language";
import { getSearchQuery, searchPanelOpen } from "@codemirror/search";
import type { EditorState, Text } from "@codemirror/state";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import { WidgetType, type EditorView } from "@codemirror/view";
import type { DecorationCollector, DecorationContext } from "./types";
import { CALLOUT_RE, calloutTitleFallback, calloutTypeName } from "./callout-data";
import { calloutFoldOverride, setCalloutFold } from "./callout-fold";
import { CalloutHeaderWidget } from "./callout-header";
import { foldOwnedFacet } from "./folds";
import {
  deriveRevealContext,
  isRevealed,
  type RevealContext,
  type RevealRule,
} from "./reveal-policy";
import { renderModeFacet } from "./render-mode";

/**
 * Callouts are line-decorated live-preview blocks, not a monolithic widget:
 * only the header line is replaced; the body stays real editor lines so every
 * construct (display math, GFM tables, mermaid, embeds, nested lists, nested
 * callouts, query fences) renders through the normal pipeline.
 */

/** Slack around the walk window for search matches: the find highlighter
 *  paints per visible range with this margin, so a match straddling the
 *  window edge still counts as active. */
const SEARCH_HIGHLIGHT_MARGIN = 250;

interface CachedRevealContext {
  readonly hasFocus: boolean;
  readonly from: number;
  readonly to: number;
  readonly context: RevealContext;
}

const revealContextCache = new WeakMap<EditorState, CachedRevealContext>();

/**
 * Matches the find panel is currently painting, clamped to `window`.
 *
 * Empty while the panel is closed: without a panel `getSearchQuery` falls back
 * to the selection text, and an ordinary drag selection would otherwise force
 * raw source (ADR-0142).
 */
function searchHighlightRanges(
  state: EditorState,
  window: DecorationContext["window"],
): { from: number; to: number }[] {
  if (!searchPanelOpen(state)) return [];
  const query = getSearchQuery(state);
  if (!query.valid || query.search.length === 0) return [];

  const from = Math.max(0, window.from - SEARCH_HIGHLIGHT_MARGIN);
  const to = Math.min(state.doc.length, window.to + SEARCH_HIGHLIGHT_MARGIN);
  const ranges: { from: number; to: number }[] = [];
  const cursor = query.getCursor(state, from, to);
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    ranges.push({ from: next.value.from, to: next.value.to });
  }
  return ranges;
}

/**
 * The shared `RevealPolicy` snapshot for one decoration walk: editor state
 * plus focus, with the active find highlights attached. Memoized per state
 * (states are immutable), so every handler in a walk reuses one derivation.
 */
export function revealContextFor(ctx: DecorationContext): RevealContext {
  const cached = revealContextCache.get(ctx.state);
  if (
    cached &&
    cached.hasFocus === ctx.hasFocus &&
    cached.from === ctx.window.from &&
    cached.to === ctx.window.to
  ) {
    return cached.context;
  }
  const context = deriveRevealContext(ctx.state, {
    hasFocus: ctx.hasFocus,
    searchHighlightRanges: searchHighlightRanges(ctx.state, ctx.window),
  });
  revealContextCache.set(ctx.state, {
    hasFocus: ctx.hasFocus,
    from: ctx.window.from,
    to: ctx.window.to,
    context,
  });
  return context;
}

/** Whole-callout raw source: the chip override or a find match. A plain
 *  selection does not open it — the body's constructs own their own reveals. */
const CALLOUT_RAW_RULE: RevealRule = {
  granularity: "block",
  selectionMode: "search-only",
  allowRawOverride: "callout",
};

/** Header editing reveal, inline-mark style: the header line shows its source
 *  while the selection touches it. */
const CALLOUT_HEADER_RULE: RevealRule = {
  granularity: "line",
  selectionMode: "caret-or-range",
};

class CalloutFoldedWidget extends WidgetType {
  constructor(
    private readonly from: number,
    private readonly headerFrom: number,
  ) {
    super();
  }

  eq(other: CalloutFoldedWidget): boolean {
    return other.from === this.from && other.headerFrom === this.headerFrom;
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
      // Expanding is the same view-state toggle the chevron uses: the marker
      // stays as authored.
      view.dispatch({
        effects: setCalloutFold.of({
          pos: this.headerFrom,
          collapsed: false,
        }),
        selection: { anchor: this.from },
      });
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
  type: string;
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
    type: calloutTypeName(match[1]),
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

/**
 * A callout's header line owns its fold. Obsidian folds a callout only through
 * the authored `[!type]-` marker: a marker-less callout has no fold at all, so
 * generic fold chrome (chevron, fold-all) adds none on this line. Body lines
 * are not owned — their folds stay normal.
 */
export function calloutHeaderFoldOwned(
  state: EditorState,
  lineStart: number,
  _lineEnd: number,
): boolean {
  // Source mode renders no callout header widget; its fold control comes from
  // the generic provider/chevron path instead of being suppressed.
  if (state.facet(renderModeFacet) === "source") return false;
  const line = state.doc.lineAt(lineStart);
  // Cheap reject: only a header carries the `[!type]` marker. A body line that
  // happens to contain it resolves to a callout whose header is another line,
  // so the tree lookup below runs for headers only.
  if (!line.text.includes("[!")) return false;
  // Resolve from the end of the line: a nested callout's blockquote starts
  // after the outer `> ` marker, so the innermost node is the nested callout.
  const info = enclosingCallout(state, Math.max(line.from, line.to - 1));
  return info !== null && state.doc.lineAt(info.from).from === line.from;
}

/** Fold-chrome ownership for callout headers; see `calloutHeaderFoldOwned`. */
export const calloutFoldOwnership = foldOwnedFacet.of(calloutHeaderFoldOwned);

/** The nearest callout enclosing this node's *parent* (null at top level). */
function parentCalloutOf(
  state: EditorState,
  node: SyntaxNode,
): CalloutInfo | null {
  for (let n = node.parent; n; n = n.parent) {
    const info = calloutInfoAt(state, n);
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

/** Shell classes for a block widget inside a callout (math, table, mermaid …):
 *  the kernel wraps the widget root so the callout background, border, and
 *  inset continue across block-level widgets without touching their layout. */
export function calloutShellClass(
  state: EditorState,
  from: number,
  to: number,
): string | null {
  // Nearest callout + its parent, so a widget inside a nested callout paints
  // the outer card and hosts the nested inset card like a nested line does.
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(from, 1);
  let inner: CalloutInfo | null = null;
  let outer: CalloutInfo | null = null;
  for (; node; node = node.parent) {
    const info = calloutInfoAt(state, node);
    if (!info) continue;
    if (!inner) inner = info;
    else {
      outer = info;
      break;
    }
  }
  if (!inner) return null;
  // A block widget replaces the lines it covers, so the callout's own
  // `cm-callout-last` never reaches them. The shell carries the card's bottom
  // edge instead, or the callout looks like it ends above the widget.
  const doc = state.doc;
  const endLine = doc.lineAt(Math.max(from, to - 1)).number;
  const closesInner =
    endLine === doc.lineAt(Math.max(inner.from, inner.to - 1)).number;
  const classes = ["cm-callout-shell", `cm-callout-${inner.type}`];
  if (!outer) {
    if (closesInner) classes.push("cm-callout-shell-last");
    return classes.join(" ");
  }
  classes.push(`cm-callout-under-${outer.type}`, "cm-callout-nested-card");
  if (closesInner) classes.push("cm-callout-nested-last");
  if (endLine === doc.lineAt(Math.max(outer.from, outer.to - 1)).number) {
    classes.push("cm-callout-shell-last");
  }
  return classes.join(" ");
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
  const foldMarker = match[2] ?? "";
  const type = calloutTypeName(rawType);
  const reveal = revealContextFor(ctx);
  // Obsidian synthesizes the title from the type when the marker has none.
  const title = match[3] || calloutTitleFallback(type);
  const endLine = doc.lineAt(nodeRef.to);
  const bodyFrom =
    endLine.number > firstLine.number
      ? doc.line(firstLine.number + 1).from
      : null;
  // The marker decides how a callout starts; a chevron click overrides it for
  // the session, not the note (Obsidian's `is-collapsed` class).
  const wantsCollapsed =
    calloutFoldOverride(ctx.state, firstLine.from) ?? foldMarker === "-";

  // The container paints every row it spans, nested callouts included: the
  // card must stay continuous, and a nested callout draws its own inset card
  // on top (a pseudo element), so no line ever carries two card colours.
  const parent = parentCalloutOf(ctx.state, nodeRef);
  const nested = nestedCallouts(nodeRef, doc, ctx.window);
  const startLine = doc.lineAt(Math.max(nodeRef.from, ctx.window.from));
  const stopLine = doc.lineAt(Math.min(nodeRef.to, ctx.window.to));
  // The container paints every row it spans, nested callouts included: the
  // card must stay continuous, and a nested callout draws its own inset card
  // on top (a pseudo element), so no line ever carries two card colours.
  const owned: { pos: number; insideNested: boolean }[] = [];
  for (let ln = startLine.number; ln <= stopLine.number; ln++) {
    const line = doc.line(ln);
    // Overlap, not containment: a nested Blockquote node starts after its
    // line's `> ` marker, so line.from sits before range.from.
    owned.push({
      pos: line.from,
      insideNested: nested.some(
        (range) => line.from <= range.to && line.to >= range.from,
      ),
    });
  }

  const firstOwned = owned[0].pos;
  const lastOwned = owned[owned.length - 1].pos;
  // Rounded caps belong to the callout's real bounds, not to a window slice
  // that happens to start mid-callout.
  const windowHasStart = startLine.number === doc.lineAt(nodeRef.from).number;
  const windowHasEnd = stopLine.number === doc.lineAt(nodeRef.to).number;
  for (const { pos, insideNested } of owned) {
    collector.addLineClass(pos, "cm-callout");
    // A row inside a child callout shows *this* card; the child supplies its
    // own colours through `--callout-*` on the inset pseudo.
    collector.addLineClass(
      pos,
      insideNested ? `cm-callout-under-${type}` : `cm-callout-${type}`,
    );
    if (parent) {
      // Nested: the inset card owns this callout's edges, the parent owns the
      // outer card's caps.
      collector.addLineClass(pos, "cm-callout-nested-card");
      if (windowHasStart && pos === firstOwned) {
        collector.addLineClass(pos, "cm-callout-nested-first");
      }
      if (windowHasEnd && pos === lastOwned) {
        collector.addLineClass(pos, "cm-callout-nested-last");
      }
      continue;
    }
    if (windowHasStart && pos === firstOwned) {
      collector.addLineClass(pos, "cm-callout-first");
    }
    if (windowHasEnd && pos === lastOwned) {
      collector.addLineClass(pos, "cm-callout-last");
    }
  }

  if (
    isRevealed(
      reveal,
      { from: nodeRef.from, to: nodeRef.to },
      CALLOUT_RAW_RULE,
    )
  ) {
    for (const { pos } of owned) collector.addLineClass(pos, "cm-callout-raw");
    // Raw source: stop at the blockquote so inline marks and every nested
    // block widget stay undecked and the markdown text shows verbatim.
    return { callout: true, collapsed: true };
  }

  // A replaced range under the caret leaves the caret hidden: the body stays
  // visible while the caret is inside it, and the chevron reports that state.
  // Once the caret leaves, the requested fold applies.
  const collapsed =
    wantsCollapsed &&
    bodyFrom !== null &&
    !(ctx.headPos >= bodyFrom && ctx.headPos <= nodeRef.to);

  const caretInHeader = isRevealed(
    reveal,
    { from: firstLine.from, to: firstLine.to },
    CALLOUT_HEADER_RULE,
  );
  if (
    !caretInHeader &&
    firstLine.from >= ctx.window.from &&
    firstLine.from <= ctx.window.to
  ) {
    collector.addReplace(
      firstLine.from,
      firstLine.to,
      new CalloutHeaderWidget(rawType, title, foldMarker, collapsed, firstLine.from),
    );
  }

  if (collapsed && bodyFrom !== null) {
    collector.addReplace(
      bodyFrom,
      endLine.to,
      new CalloutFoldedWidget(bodyFrom, firstLine.from),
      true,
      true,
    );
  }

  return { callout: true, collapsed };
}
