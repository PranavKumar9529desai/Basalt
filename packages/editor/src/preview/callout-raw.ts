import {
  StateEffect,
  StateField,
  type EditorState,
  type Text,
} from "@codemirror/state";
import { CALLOUT_RE } from "./callout-data";
import { renderModeFacet } from "./render-mode";

/**
 * Raw-source mode for a callout (the `</>` chip).
 *
 * A callout is line-decorated, so "raw" cannot be a widget `reveal`: the whole
 * callout must stop decorating — header widget, inline marks, and every block
 * widget inside it. The handler returns `collapsed` to stop the walk at the
 * blockquote while this field holds its range.
 *
 * Ownership is hierarchical: a nested callout's range may sit inside a raw
 * outer callout's range and keeps its own state (invisible while the outer is
 * raw, restored when the outer returns to rendered markdown).
 */
export interface CalloutRange {
  from: number;
  to: number;
}

export const setCalloutRaw = StateEffect.define<CalloutRange>();
export const clearCalloutRaw = StateEffect.define<CalloutRange>();

const EMPTY: readonly CalloutRange[] = [];

/** `from` still opens a callout: its first line must carry `> [!type]`. A
 *  mapped range whose header was deleted, un-quoted, or rewritten to another
 *  construct is stale and must not claim lines. */
function opensCallout(doc: Text, from: number): boolean {
  if (from < 0 || from > doc.length) return false;
  return CALLOUT_RE.test(doc.sliceString(from, doc.lineAt(from).to));
}

/**
 * Keep a raw range while the caret is inside it. A raw callout nested inside
 * another raw callout stays too: it is not visible anyway, and dropping it
 * would lose the child's source state when the outer callout is closed.
 */
function retained(
  ranges: readonly CalloutRange[],
  selection: EditorState["selection"],
): readonly CalloutRange[] {
  const selected = ranges.filter((range) =>
    selection.ranges.some(
      (sel) => sel.from <= range.to && sel.to >= range.from,
    ),
  );
  if (selected.length === ranges.length) return ranges;
  return ranges.filter(
    (range) =>
      selected.includes(range) ||
      selected.some((outer) => outer.from <= range.from && outer.to >= range.to),
  );
}

export const calloutRawField = StateField.define<readonly CalloutRange[]>({
  create: () => EMPTY,
  update(value, tr) {
    let next: readonly CalloutRange[] = value;
    if (tr.docChanged && value.length) {
      next = value.map((range) => ({
        from: tr.changes.mapPos(range.from, -1),
        to: tr.changes.mapPos(range.to, 1),
      }));
    }

    let explicit = false;
    for (const effect of tr.effects) {
      if (effect.is(setCalloutRaw)) {
        explicit = true;
        next = [
          ...next.filter((range) => range.from !== effect.value.from),
          { from: effect.value.from, to: effect.value.to },
        ];
      } else if (effect.is(clearCalloutRaw)) {
        explicit = true;
        next = next.filter((range) => range.from !== effect.value.from);
      }
    }

    if (next.length === 0) return EMPTY;

    // Raw source is a live-preview affordance: reading mode and export never
    // apply it, and a live→reading switch drops whatever was open.
    if (tr.state.facet(renderModeFacet) !== "live") return EMPTY;

    if (tr.docChanged) {
      next = next.filter((range) => opensCallout(tr.state.doc, range.from));
      if (next.length === 0) return EMPTY;
    }

    // Leaving the callout closes raw source. The toggle transaction (explicit
    // effect) and effect-only transactions (preview window sync, scroll
    // snapshots) must not clear it: only a real selection change or an edit.
    if (!explicit && (tr.selection !== undefined || tr.docChanged)) {
      next = retained(next, tr.newSelection);
    }
    return next.length === 0 ? EMPTY : next;
  },
});

/** The nearest (innermost) raw callout containing `pos`, if any. */
export function rawCalloutAt(
  state: EditorState,
  pos: number,
): CalloutRange | null {
  if (state.facet(renderModeFacet) !== "live") return null;
  let best: CalloutRange | null = null;
  for (const range of state.field(calloutRawField, false) ?? EMPTY) {
    if (pos < range.from || pos > range.to) continue;
    if (!best || range.to - range.from < best.to - best.from) best = range;
  }
  return best;
}

export function isCalloutRaw(state: EditorState, from: number): boolean {
  return rawCalloutAt(state, from) !== null;
}
