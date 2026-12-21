/**
 * Live Preview — the single owner of cached decoration sets.
 *
 * The two-tier seam stays where ADR-0120 put it (inline marks in a ViewPlugin,
 * block widgets in a StateField). What changes here is ownership: one module
 * holds both sets together with the tree, style and visible coverage they were
 * built for, so an ordinary edit maps them through `ChangeDesc` instead of
 * re-walking the syntax tree. Invalidation follows CodeMirror's
 * `TreeHighlighter`: a real tree/style/viewport change rebuilds; an edit that
 * leaves the relevant structure intact only maps.
 *
 * ADR-0120's synchronous lookahead belongs to the rebuild path, not to every
 * keystroke; ADR-0122 records the amendment.
 */
import { syntaxTree } from "@codemirror/language";
import type {
  ChangeDesc,
  EditorSelection,
  EditorState,
  Range,
  Text,
  Transaction,
} from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";
import { Decoration, type DecorationSet } from "@codemirror/view";
import {
  blockHostFacet,
  blockWidgetsFor,
  type AnyBlockWidgetSpec,
  type BlockHost,
} from "../block-widgets/registry";
import {
  buildPreviewWindow,
  type PreviewBuild,
  type PreviewWindow,
} from "./collector";
import type { PreviewBuildOptions } from "./collector/walk";
import { tableRawModeField, type TableRawRange } from "../block-widgets/table-state";
import { calloutRawField, type CalloutRange } from "./callout-raw";
import { compositionField } from "./composition";
import { pointerHoldField } from "./pointer-hold";
import { renderModeFacet, type PreviewBuildMode } from "./render-mode";
import { PARSE_LOOKAHEAD_CHARS } from "./collector/constants";
import type { RevealSpan } from "./types";

/** Facet-derived inputs that change decoration output without a tree edit. */
export interface PreviewDecorationStyle {
  readonly renderMode: string;
  readonly buildMode: PreviewBuildMode;
  readonly hasFocus: boolean;
  readonly pointerHold: boolean;
  readonly composing: boolean;
  readonly specs: readonly AnyBlockWidgetSpec[];
  readonly host: BlockHost | undefined;
  readonly rawCallouts: readonly CalloutRange[] | undefined;
  readonly rawTable: TableRawRange | null | undefined;
}

/** A build plus the identity it is valid for. */
export interface PreviewDecorationCache extends PreviewBuild {
  /** Visible coverage (no overscan) this set was built to decorate. */
  readonly coverage: PreviewWindow;
  /** Tree the sets came from; a different relevant tree invalidates them. */
  readonly tree: Tree;
  /** Facet identity that produced the sets. */
  readonly style: PreviewDecorationStyle;
  /**
   * True only when the fused walk ran for this value. Mapping sets it to
   * false: the inline tier then knows the walk did not see the current
   * selection/focus and re-derives its reveal-sensitive decorations itself.
   */
  readonly rebuilt: boolean;
  /**
   * Atomic ranges owned by the block tier: widget replaces only. Concealments
   * are atoms of the inline tier's provider, so the two sets stay disjoint.
   */
  readonly blockAtomicRanges: DecorationSet;
}

export function previewDecorationStyle(
  state: EditorState,
  buildMode: PreviewBuildMode,
  hasFocus: boolean,
): PreviewDecorationStyle {
  return {
    renderMode: state.facet(renderModeFacet),
    buildMode,
    hasFocus,
    pointerHold: state.field(pointerHoldField, false) ?? false,
    composing: state.field(compositionField, false) ?? false,
    specs: blockWidgetsFor(state),
    host: state.facet(blockHostFacet),
    rawCallouts: state.field(calloutRawField, false),
    rawTable: state.field(tableRawModeField, false),
  };
}

function sameStyle(a: PreviewDecorationStyle, b: PreviewDecorationStyle): boolean {
  return (
    a.renderMode === b.renderMode &&
    a.buildMode === b.buildMode &&
    a.hasFocus === b.hasFocus &&
    a.pointerHold === b.pointerHold &&
    a.composing === b.composing &&
    a.specs === b.specs &&
    a.host === b.host &&
    a.rawCallouts === b.rawCallouts &&
    a.rawTable === b.rawTable
  );
}

/** Atomic ranges the block tier owns: widget replaces only. Concealments are
 *  atoms of the inline tier, so filtering them here keeps the two providers
 *  disjoint instead of stacking duplicate atoms on every hidden delimiter. */
function blockAtomics(set: DecorationSet): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  set.between(0, 1e9, (from, to, deco) => {
    if (deco.spec.widget !== undefined) ranges.push(deco.range(from, to));
  });
  return ranges.length ? Decoration.set(ranges, true) : Decoration.none;
}

export function decorateCache(
  build: PreviewBuild,
  coverage: PreviewWindow,
  tree: Tree,
  style: PreviewDecorationStyle,
  rebuilt = true,
): PreviewDecorationCache {
  return {
    ...build,
    coverage,
    tree,
    style,
    rebuilt,
    blockAtomicRanges: blockAtomics(build.atomicRanges),
  };
}

/** Rebuild the sets for a window and adopt the resulting tree identity. */
export function buildDecorationCache(
  state: EditorState,
  window: PreviewWindow,
  coverage: PreviewWindow,
  opts: PreviewBuildOptions,
): PreviewDecorationCache {
  const build = buildPreviewWindow(state, window, opts);
  return decorateCache(
    build,
    coverage,
    syntaxTree(state),
    previewDecorationStyle(state, build.mode, opts.hasFocus ?? false),
  );
}

export function mapWindow(
  window: PreviewWindow,
  changes: ChangeDesc,
): PreviewWindow {
  return {
    from: changes.mapPos(window.from, -1),
    to: changes.mapPos(window.to, 1),
  };
}

/** Map all four sets and both windows through one change set. */
export function mapDecorationCache(
  value: PreviewDecorationCache,
  changes: ChangeDesc,
): PreviewDecorationCache {
  const mapped: PreviewDecorationCache = {
    ...value,
    decorations: value.decorations.map(changes),
    inlineDecorations: value.inlineDecorations.map(changes),
    blockDecorations: value.blockDecorations.map(changes),
    atomicRanges: value.atomicRanges.map(changes),
    blockAtomicRanges: value.blockAtomicRanges.map(changes),
    codeBlockRanges: value.codeBlockRanges.map((range) => ({
      from: changes.mapPos(range.from, -1),
      to: changes.mapPos(range.to, 1),
    })),
    revealSpans: value.revealSpans.map((span) => ({
      from: changes.mapPos(span.from, -1),
      to: changes.mapPos(span.to, 1),
      reveal: span.reveal,
    })),
    window: mapWindow(value.window, changes),
    coverage: mapWindow(value.coverage, changes),
    // A mapped value was not produced by a walk in this transaction.
    rebuilt: false,
  };
  return mapped;
}

function covers(window: PreviewWindow, required: PreviewWindow): boolean {
  return window.from <= required.from && window.to >= required.to;
}

/** Node-type stack at one boundary. Structural identity at the edit edges is
 *  the cheap proxy for "the tree under the edit still says the same thing". */
function stackAt(tree: Tree, pos: number, side: -1 | 1): string {
  if (tree.length === 0) return "";
  const at = Math.max(0, Math.min(pos, tree.length));
  let node: SyntaxNode | null = tree.resolveInner(at, side);
  const names: string[] = [];
  while (node) {
    names.push(node.type.name);
    node = node.parent;
  }
  return names.join("/");
}

/** Containers whose node type alone fully determines the decoration output of
 *  an edit inside them. Anything else (a heading, highlight, wikilink, code
 *  block, table, callout, …) can change its decorations without changing the
 *  node-type stack: a highlight color emoji, a marker-only heading gaining a
 *  title, `[[]]` gaining a target. Those edits rebuild instead of mapping. */
const INERT_STACK_TYPES = new Set(["Document", "Paragraph"]);

function isInertAt(tree: Tree, pos: number, side: -1 | 1): boolean {
  if (tree.length === 0) return true;
  const at = Math.max(0, Math.min(pos, tree.length));
  let node: SyntaxNode | null = tree.resolveInner(at, side);
  while (node) {
    if (!INERT_STACK_TYPES.has(node.type.name)) return false;
    node = node.parent;
  }
  return true;
}

function sameRelevantTree(
  before: Tree,
  after: Tree,
  changes: ChangeDesc,
): boolean {
  let same = true;
  changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    if (!same) return;
    // Structural identity at both edit edges…
    if (
      stackAt(before, fromA, 1) !== stackAt(after, fromB, 1) ||
      stackAt(before, toA, -1) !== stackAt(after, toB, -1)
    ) {
      same = false;
      return;
    }
    // …plus content-insensitive ancestry: an edit inside an attribute-bearing
    // construct (highlight color, heading title, wikilink target, fence info)
    // keeps the same stack but changes what the construct renders.
    if (
      !isInertAt(before, fromA, 1) ||
      !isInertAt(before, toA, -1) ||
      !isInertAt(after, fromB, 1) ||
      !isInertAt(after, toB, -1)
    ) {
      same = false;
    }
  });
  return same;
}

/** An edit inside a widget's span changes what the widget displays: mapping
 *  would leave the old content on screen. */
function touchesWidget(set: DecorationSet, changes: ChangeDesc): boolean {
  let touched = false;
  changes.iterChangedRanges((fromA, toA) => {
    if (touched) return;
    const end = Math.max(toA, fromA);
    set.between(fromA - 1, end + 1, (from, to, deco) => {
      if (deco.spec.widget !== undefined && from <= end && to >= fromA) {
        touched = true;
      }
    });
  });
  return touched;
}

/** Collapsed-caret reveal predicates (ADR-0142: non-empty selections keep
 *  widgets rendered, leaving decoration output unchanged). */
function selectionTouches(
  selection: EditorSelection,
  from: number,
  to: number,
): boolean {
  return selection.ranges.some(
    (range) => range.empty && range.from <= to && range.to >= from,
  );
}

function selectionInside(
  selection: EditorSelection,
  from: number,
  to: number,
): boolean {
  return selection.ranges.some(
    (range) => range.empty && range.from > from && range.to < to,
  );
}

function hasNonEmptyRange(selection: EditorSelection): boolean {
  return selection.ranges.some((range) => !range.empty);
}

/** Line-granular caret reveal: an empty caret on any line the span covers. */
function caretOnSpanLines(
  selection: EditorSelection,
  doc: Text,
  from: number,
  to: number,
): boolean {
  const first = doc.lineAt(Math.min(from, doc.length)).number;
  const last = doc.lineAt(Math.min(to, doc.length)).number;
  return selection.ranges.some((range) => {
    if (!range.empty) return false;
    const line = doc.lineAt(range.from).number;
    return line >= first && line <= last;
  });
}

/** Whether one recorded reveal span flips its reveal state across `tr`.
 *  Spans are compared in current coordinates: the recorded span describes the
 *  pre-transaction document, so it is mapped first, exactly like the caret. */
function revealSpanInvalidates(
  span: RevealSpan,
  before: EditorSelection,
  after: EditorSelection,
  tr: Transaction,
): boolean {
  const mapped = {
    from: tr.changes.mapPos(span.from, -1),
    to: tr.changes.mapPos(span.to, 1),
  };
  switch (span.reveal) {
    case "line":
      return (
        caretOnSpanLines(before, tr.startState.doc, span.from, span.to) !==
        caretOnSpanLines(after, tr.state.doc, mapped.from, mapped.to)
      );
    case "inside":
      return (
        selectionInside(before, span.from, span.to) !==
        selectionInside(after, mapped.from, mapped.to)
      );
    case "caret":
      return (
        selectionTouches(before, span.from, span.to) !==
        selectionTouches(after, mapped.from, mapped.to)
      );
  }
}

/** Reveal granularity a widget declares for itself. Block widgets carry it on
 *  their kernel descriptor; inline widgets (task checkbox, signifier chips)
 *  have no descriptor and declare it directly. */
interface WidgetReveal {
  readonly reveal?: "caret" | "inside" | "never";
  readonly descriptor?: {
    readonly reveal?: "caret" | "inside" | "never";
    readonly span?: { readonly from: number; readonly to: number };
  };
}

/** Block-widget reveal invalidation. Inline reveal no longer lives in this
 *  cache: the inline tier re-derives it from the viewport with live focus, so
 *  only block spans (and the keep-rendered non-empty selection gate) can
 *  invalidate the block set here.
 *
 *  Runs on every selection change, including document changes that also move
 *  the selection: pressing Enter beside a widget, backspace joining lines, or
 *  undo/redo can cross a block reveal boundary in the same transaction.
 *  Spans are compared in current coordinates, so an edit that moves the
 *  widget and the caret together is judged on where they end up. */
function blockSelectionInvalidates(
  value: PreviewDecorationCache,
  tr: Transaction,
): boolean {
  const before = tr.startState.selection;
  const after = tr.state.selection;
  if (before.eq(after) || !value.hasFocus) return false;
  // Starting or ending any non-empty selection switches the keep-rendered
  // gate for block widgets; rebuild once at the transition.
  if (hasNonEmptyRange(before) !== hasNonEmptyRange(after)) return true;

  // Recorded spans are the ones the emitted set cannot show: a widget omitted
  // while its source was revealed, or a beside-source spec that emits nothing
  // while untouched. Leaving (or entering) any of them is a rebuild.
  for (const span of value.revealSpans) {
    if (revealSpanInvalidates(span, before, after, tr)) return true;
  }

  let widgetChanged = false;
  value.blockDecorations.between(0, 1e9, (from, to, deco) => {
    if (widgetChanged) return;
    const widget = (deco.spec as { widget?: WidgetReveal }).widget;
    // Non-revealing widgets (signifier chips, table chrome) have no reveal
    // state to cross; marker-span widgets flip only when the exact span is
    // entered or left, so a vertical move elsewhere on the line leaves the
    // set alone.
    const reveal = widget?.descriptor?.reveal ?? widget?.reveal;
    if (reveal === "never") return;
    // A beside-source preview is a point widget: its reveal follows the
    // source span, not the point where it is mounted.
    const span = widget?.descriptor?.span ?? { from, to };
    const mapped = {
      from: tr.changes.mapPos(span.from, -1),
      to: tr.changes.mapPos(span.to, 1),
    };
    if (reveal === "caret") {
      if (
        selectionTouches(before, span.from, span.to) !==
        selectionTouches(after, mapped.from, mapped.to)
      ) {
        widgetChanged = true;
      }
      return;
    }
    if (reveal === "inside") {
      if (
        selectionInside(before, span.from, span.to) !==
        selectionInside(after, mapped.from, mapped.to)
      ) {
        widgetChanged = true;
      }
      return;
    }
    // Descriptor-less replaces (the multi-line highlight collapse) are
    // caret-sensitive over their own range. Line-granular inline widgets
    // (embeds, code headers) reveal from the whole line, so compare that too.
    if (
      selectionTouches(before, span.from, span.to) !==
        selectionTouches(after, mapped.from, mapped.to) ||
      selectionInside(before, span.from, span.to) !==
        selectionInside(after, mapped.from, mapped.to) ||
      caretOnSpanLines(before, tr.startState.doc, span.from, span.to) !==
        caretOnSpanLines(after, tr.state.doc, mapped.from, mapped.to)
    ) {
      widgetChanged = true;
    }
  });
  return widgetChanged;
}

export interface InvalidationInput {
  /** A fresh viewport arrived through `setPreviewWindow` this transaction. */
  readonly viewportChanged?: boolean;
}

/**
 * TreeHighlighter-style decision: map when the cached coverage still holds
 * and the relevant tree/style is intact; rebuild on a real invalidation.
 */
export function decorationInvalidation(
  value: PreviewDecorationCache,
  tr: Transaction,
  required: PreviewWindow,
  style: PreviewDecorationStyle,
  input: InvalidationInput = {},
): "map" | "rebuild" {
  if (input.viewportChanged || !sameStyle(value.style, style)) return "rebuild";

  const tree = syntaxTree(tr.state);
  if (tree.type !== value.tree.type) return "rebuild";
  if (!covers(mapWindow(value.window, tr.changes), required)) return "rebuild";

  if (!tr.docChanged) {
    if (blockSelectionInvalidates(value, tr)) return "rebuild";
    // Background parse growth replaces the tree without a document edit. That
    // is the catch-up that resolves placeholders and extends atomic ranges.
    return tree === value.tree ? "map" : "rebuild";
  }
  if (touchesWidget(value.blockDecorations, tr.changes)) return "rebuild";
  // A document change can also move the caret across a block reveal boundary
  // (Enter beside a widget, backspace joining lines, undo/redo).
  if (blockSelectionInvalidates(value, tr)) return "rebuild";
  return sameRelevantTree(value.tree, tree, tr.changes) ? "map" : "rebuild";
}

/** Lines rendered beyond the viewport on each side. */
export const OVERSCAN_LINES = 30;

/** Scroll slack, in lines, a decorated window absorbs without a new walk. */
export const WINDOW_HYSTERESIS_LINES = 15;

/** Extra lines a retained window carries past the visible coverage. */
export const MAX_WINDOW_EXTRA_LINES =
  2 * (OVERSCAN_LINES + WINDOW_HYSTERESIS_LINES);

/** Character counterpart, so a few very long lines cannot hide a whole note. */
export const MAX_WINDOW_EXTRA_CHARS =
  MAX_WINDOW_EXTRA_LINES * PARSE_LOOKAHEAD_CHARS;

/**
 * Bounds a retained window against the visible coverage. A whole-note span
 * over a small viewport fails the line cap or the character cap; a small note
 * whose whole document is covered passes. Document mode is the export/print
 * path, where a whole-document span is the contract.
 */
export function isBoundedPreviewWindow(
  doc: Text,
  decorated: PreviewWindow,
  coverage: PreviewWindow,
  mode: PreviewBuildMode = "window",
): boolean {
  if (mode === "document") return true;
  const decoratedLines =
    doc.lineAt(decorated.to).number - doc.lineAt(decorated.from).number + 1;
  const coveredLines =
    doc.lineAt(coverage.to).number - doc.lineAt(coverage.from).number + 1;
  if (decoratedLines > coveredLines + MAX_WINDOW_EXTRA_LINES) return false;
  return (
    decorated.to - decorated.from <=
    coverage.to - coverage.from + MAX_WINDOW_EXTRA_CHARS
  );
}

/**
 * A truncated build may be discarded while the current set still covers what
 * the user sees. Positions stay valid only when no document change happened.
 */
export function shouldKeepPreviousBuild(
  doc: Text,
  value: PreviewBuild,
  next: PreviewBuild,
  required: PreviewWindow,
  docChanged: boolean,
): boolean {
  return (
    !next.complete &&
    !docChanged &&
    value.complete &&
    value.mode === next.mode &&
    isBoundedPreviewWindow(doc, value.window, required, value.mode) &&
    value.window.from <= required.from &&
    value.window.to >= required.to
  );
}
