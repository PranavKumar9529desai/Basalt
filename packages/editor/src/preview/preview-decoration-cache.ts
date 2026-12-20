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
  Text,
  Transaction,
} from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";
import type { DecorationSet } from "@codemirror/view";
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

export function decorateCache(
  build: PreviewBuild,
  coverage: PreviewWindow,
  tree: Tree,
  style: PreviewDecorationStyle,
): PreviewDecorationCache {
  return { ...build, coverage, tree, style };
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
    codeBlockRanges: value.codeBlockRanges.map((range) => ({
      from: changes.mapPos(range.from, -1),
      to: changes.mapPos(range.to, 1),
    })),
    window: mapWindow(value.window, changes),
    coverage: mapWindow(value.coverage, changes),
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

function sameRelevantTree(
  before: Tree,
  after: Tree,
  changes: ChangeDesc,
): boolean {
  let same = true;
  changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    if (
      same &&
      (stackAt(before, fromA, 1) !== stackAt(after, fromB, 1) ||
        stackAt(before, toA, -1) !== stackAt(after, toB, -1))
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

/** Caret-sensitive decorations on one line, in document order. */
function inlineLineSignature(
  set: DecorationSet,
  state: EditorState,
  head: number,
): string {
  const line = state.doc.lineAt(head);
  const parts: string[] = [];
  set.between(line.from, line.to, (from, to, deco) => {
    const spec = deco.spec as { class?: string; widget?: unknown };
    const kind =
      typeof spec.class === "string"
        ? spec.class
        : spec.widget === undefined
          ? "hide"
          : "widget";
    parts.push(`${from}:${to}:${kind}`);
  });
  return parts.join(",");
}

/** Marks whose visibility depends on whether the caret touches their span
 *  (wikilinks, emphasis, highlights, inline code). */
function selectionCrossesRevealMark(
  value: PreviewDecorationCache,
  before: EditorSelection,
  after: EditorSelection,
): boolean {
  let changed = false;
  value.decorations.between(0, 1e9, (from, to, deco) => {
    if (changed || from === to) return;
    const cls = (deco.spec as { class?: unknown }).class;
    if (typeof cls !== "string" || cls.length === 0) return;
    if (
      selectionTouches(before, from, to) !==
      selectionTouches(after, from, to)
    ) {
      changed = true;
    }
  });
  return changed;
}

/** Caret reveal switches when the head crosses a revealable widget or moves
 *  to a line with different caret-sensitive marks. Plain-prose caret motion
 *  keeps the cached sets. */
function selectionInvalidates(
  value: PreviewDecorationCache,
  tr: Transaction,
): boolean {
  const before = tr.startState.selection;
  const after = tr.state.selection;
  if (before.eq(after) || !value.hasFocus) return false;
  // Starting or ending any non-empty selection switches the keep-rendered
  // gate for block and inline widgets; rebuild once at the transition.
  if (hasNonEmptyRange(before) !== hasNonEmptyRange(after)) return true;

  let widgetChanged = false;
  value.blockDecorations.between(0, 1e9, (from, to, deco) => {
    if (widgetChanged) return;
    const descriptor = (
      deco.spec as {
        widget?: {
          descriptor?: {
            reveal?: string;
            span?: { from: number; to: number };
          };
        };
      }
    ).widget?.descriptor;
    if (!descriptor || descriptor.reveal === "never") return;
    // A beside-source preview is a point widget: its reveal follows the
    // source span, not the point where it is mounted.
    const span = descriptor.span ?? { from, to };
    if (
      selectionTouches(before, span.from, span.to) !==
        selectionTouches(after, span.from, span.to) ||
      selectionInside(before, span.from, span.to) !==
        selectionInside(after, span.from, span.to)
    ) {
      widgetChanged = true;
    }
  });
  if (widgetChanged) return true;
  if (selectionCrossesRevealMark(value, before, after)) return true;

  return (
    inlineLineSignature(value.decorations, tr.startState, before.main.head) !==
    inlineLineSignature(value.decorations, tr.state, after.main.head)
  );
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
    if (selectionInvalidates(value, tr)) return "rebuild";
    // Background parse growth replaces the tree without a document edit. That
    // is the catch-up that resolves placeholders and extends atomic ranges.
    return tree === value.tree ? "map" : "rebuild";
  }
  if (touchesWidget(value.blockDecorations, tr.changes)) return "rebuild";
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
