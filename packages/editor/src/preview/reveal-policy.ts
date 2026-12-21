/**
 * RevealPolicy — the single source of truth for live preview syntax reveal
 * and parse completeness across inline (Tier 1) and block (Tier 2) layers.
 *
 * Pure and declarative: no DOM, no view reads. Callers derive an immutable
 * `RevealContext` snapshot from `EditorState` plus focus/search inputs and ask
 * `isRevealed` about individual spans or lines.
 */
import { syntaxTree } from "@codemirror/language";
import type { EditorState, Text } from "@codemirror/state";
import { editSessionField, type EditSession } from "./edit-session";
import { calloutRawField } from "./callout-raw";
import { compositionField } from "./composition";
import { pointerHoldField } from "./pointer-hold";
import { renderModeFacet, type RenderMode } from "./render-mode";

export interface RevealRange {
  readonly from: number;
  readonly to: number;
}

export interface RevealSelectionRange extends RevealRange {
  readonly empty: boolean;
}

/** Immutable snapshot of every input that can force raw syntax to show. */
export interface RevealContext {
  readonly hasFocus: boolean;
  readonly selectionRanges: readonly RevealSelectionRange[];
  readonly searchHighlightRanges: readonly RevealRange[];
  readonly pointerHold: boolean;
  readonly composing: boolean;
  readonly renderMode: RenderMode;
  readonly calloutRawRanges: readonly RevealRange[];
  readonly editSession: EditSession | null;
  readonly doc: Text;
}

export interface DeriveRevealContextOptions {
  readonly hasFocus: boolean;
  readonly searchHighlightRanges?: readonly { from: number; to: number }[];
}

/** Derive the reveal snapshot from editor state and focus/search inputs. */
export function deriveRevealContext(
  state: EditorState,
  opts: DeriveRevealContextOptions,
): RevealContext {
  return {
    hasFocus: opts.hasFocus,
    selectionRanges: state.selection.ranges.map((range) => ({
      from: range.from,
      to: range.to,
      empty: range.empty,
    })),
    searchHighlightRanges: opts.searchHighlightRanges ?? [],
    pointerHold: state.field(pointerHoldField, false) ?? false,
    composing: state.field(compositionField, false) ?? false,
    renderMode: state.facet(renderModeFacet),
    calloutRawRanges: state.field(calloutRawField, false) ?? [],
    editSession: state.field(editSessionField, false) ?? null,
    doc: state.doc,
  };
}

export type RevealGranularity = "line" | "span" | "block";

export type RevealSelectionMode =
  | "caret-or-range"
  | "caret-only"
  | "search-only";

export type RevealRawOverride = "callout" | "edit-session";

export interface RevealRule {
  readonly granularity: RevealGranularity;
  readonly selectionMode: RevealSelectionMode;
  /** Explicit raw-source toggle whose overlap reveals while focused. */
  readonly allowRawOverride?: RevealRawOverride;
}

function overlapsRange(span: RevealRange, range: RevealRange): boolean {
  return range.from <= span.to && range.to >= span.from;
}

/** Strict half-open overlap so abutting embeds (`![[a]]![[b]]`) stay isolated. */
function overlapsStrict(span: RevealRange, range: RevealRange): boolean {
  return Math.max(span.from, range.from) < Math.min(span.to, range.to);
}

function overlapsAny(
  span: RevealRange,
  ranges: readonly RevealRange[],
): boolean {
  return ranges.some((range) => overlapsRange(span, range));
}

function selectionReveals(
  ctx: RevealContext,
  from: number,
  to: number,
  mode: RevealSelectionMode,
): boolean {
  if (mode === "search-only") return false;

  const hasNonEmpty = ctx.selectionRanges.some((range) => !range.empty);

  switch (mode) {
    case "caret-or-range":
      return ctx.selectionRanges.some(
        (range) => range.from <= to && range.to >= from,
      );
    case "caret-only":
      return (
        !hasNonEmpty &&
        ctx.selectionRanges.some(
          (range) => range.empty && range.from <= to && range.to >= from,
        )
      );
  }
}

/**
 * Decide whether raw syntax for `span` is revealed under `rule`.
 *
 * Precedence: reading mode suppresses everything; active search matches reveal
 * even when blurred or pointer-held; blurred panes conceal everything
 * (including raw callout/table overrides); explicit raw overrides reveal while
 * focused and not pointer-held; pointer hold and IME composition suppress
 * selection-driven reveals.
 */
export function isRevealed(
  ctx: RevealContext,
  span: RevealRange,
  rule: RevealRule,
): boolean {
  if (ctx.renderMode === "reading") return false;

  if (overlapsAny(span, ctx.searchHighlightRanges)) return true;

  if (!ctx.hasFocus) return false;

  if (rule.allowRawOverride === "callout" && !ctx.pointerHold) {
    if (overlapsAny(span, ctx.calloutRawRanges)) return true;
  }
  if (
    rule.allowRawOverride === "edit-session" &&
    !ctx.pointerHold &&
    ctx.editSession !== null &&
    overlapsStrict(span, ctx.editSession)
  ) {
    return true;
  }

  if (ctx.pointerHold || ctx.composing) return false;

  if (rule.selectionMode === "search-only") return false;

  if (rule.granularity === "line") {
    const line = ctx.doc.lineAt(span.from);
    const target = {
      from: line.from,
      to: ctx.doc.lineAt(span.to).to,
    };
    return selectionReveals(ctx, target.from, target.to, rule.selectionMode);
  }

  return selectionReveals(ctx, span.from, span.to, rule.selectionMode);
}

/** A line whose non-whitespace content is only markdown block markers, e.g.
 *  `#`, `### `, `>`, or `- `. */
const MARKER_ONLY_LINE = /^(?:#{1,6}|[-+*]|\d+[.)]|>+)$/;

/**
 * True when the line containing `[from, to]` carries only block syntax markers
 * and whitespace (no visible content). Multi-line spans return false.
 */
export function isMarkerOnlyLine(doc: Text, from: number, to: number): boolean {
  if (from < 0 || to > doc.length || from > to) return false;
  const line = doc.lineAt(from);
  if (to > line.to) return false;
  const trimmed = doc.sliceString(line.from, line.to).trim();
  return trimmed.length > 0 && MARKER_ONLY_LINE.test(trimmed);
}

/** True when `[from, to]` is an empty wikilink such as `[[]]` (whitespace-only
 *  inner text counts as empty). */
export function isEmptyWikilink(doc: Text, from: number, to: number): boolean {
  if (from < 0 || to > doc.length || from > to) return false;
  const text = doc.sliceString(from, to).trim();
  return /^\[\[\s*\]\]$/.test(text);
}

function isFenceMarker(line: string): { char: string; length: number } | null {
  const match = /^(`{3,}|~{3,})$/.exec(line);
  if (!match) return null;
  return { char: match[1][0], length: match[1].length };
}

/**
 * True when `[from, to]` is a fenced code block with an opening fence and a
 * closing fence and no interior line (e.g. ```` ```\n``` ````).
 */
export function isEmptyFenceBlock(
  doc: Text,
  from: number,
  to: number,
): boolean {
  if (from < 0 || to > doc.length || from >= to) return false;

  const startLine = doc.lineAt(from);
  let endPos = to;
  if (doc.sliceString(endPos - 1, endPos) === "\n") endPos -= 1;
  if (endPos < startLine.from) return false;
  const endLine = doc.lineAt(endPos);

  // Exactly two lines: opening fence and closing fence, no interior line.
  if (endLine.number - startLine.number !== 1) return false;

  const openText = doc.sliceString(startLine.from, startLine.to).trim();
  const closeText = doc.sliceString(endLine.from, endLine.to).trim();
  const openMatch = /^(`{3,}|~{3,})/.exec(openText);
  if (!openMatch) return false;
  const openFence = openMatch[1];
  const closeFence = isFenceMarker(closeText);
  if (!closeFence) return false;
  return (
    closeFence.char === openFence[0] && closeFence.length >= openFence.length
  );
}

/**
 * Unified parse-completeness contract: the syntax tree covers everything up to
 * `to` (clamped to the document length).
 */
export function isTreeCompleteFor(state: EditorState, to: number): boolean {
  return syntaxTree(state).length >= Math.min(to, state.doc.length);
}
