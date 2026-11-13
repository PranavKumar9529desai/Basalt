import { StateEffect, StateField, type EditorState } from "@codemirror/state";

/**
 * Raw-source mode for a callout (the `</>` chip).
 *
 * A callout is line-decorated, so "raw" cannot be a widget `reveal`: the whole
 * callout must stop decorating — header widget, inline marks, and every block
 * widget inside it. The handler returns `collapsed` to stop the walk at the
 * blockquote while this field holds its range.
 */
export interface CalloutRange {
  from: number;
  to: number;
}

export const setCalloutRaw = StateEffect.define<CalloutRange>();
export const clearCalloutRaw = StateEffect.define<CalloutRange>();

function contains(ranges: readonly CalloutRange[], pos: number): boolean {
  return ranges.some((range) => pos >= range.from && pos <= range.to);
}

export const calloutRawField = StateField.define<readonly CalloutRange[]>({
  create: () => [],
  update(value, tr) {
    let next = value.map((range) => ({
      from: tr.changes.mapPos(range.from, -1),
      to: tr.changes.mapPos(range.to, 1),
    }));
    for (const effect of tr.effects) {
      if (effect.is(setCalloutRaw)) {
        next = [
          ...next.filter((range) => !contains([range], effect.value.from)),
          effect.value,
        ];
      } else if (effect.is(clearCalloutRaw)) {
        next = next.filter((range) => !contains([range], effect.value.from));
      }
    }
    return next;
  },
});

export function isCalloutRaw(state: EditorState, from: number): boolean {
  return contains(state.field(calloutRawField, false) ?? [], from);
}
