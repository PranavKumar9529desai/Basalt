import { StateEffect, StateField, type EditorState } from "@codemirror/state";
import { renderModeFacet } from "../preview/render-mode";

/** Raw document span of the single `image embed` holding parallel `object focus`. */
export interface FocusedObject {
  readonly from: number;
  readonly to: number;
}

/** Set or clear the editor's parallel `object focus` state (ADR-0146). */
export const setObjectFocus = StateEffect.define<FocusedObject | null>();

/**
 * Parallel `object focus` state for a single `image embed` (local or remote).
 *
 * Kept strictly separate from CodeMirror's range selection so clicking a
 * single image parks a collapsed caret at its edge instead of selecting text:
 * - No range-selection tint bleed or status-bar character count.
 * - Accidental typing inserts before the image instead of deleting it.
 * - Multi-unit drag, `Shift+Arrow`, and `Cmd/Ctrl+A` keep native CM6 selection.
 */
export const objectFocusField = StateField.define<FocusedObject | null>({
  create: () => null,

  update(current, tr) {
    let explicit = false;
    for (const effect of tr.effects) {
      if (effect.is(setObjectFocus)) {
        current = effect.value;
        explicit = true;
      }
    }

    if (tr.state.facet(renderModeFacet) !== "live") return null;
    if (!current) return null;

    if (tr.docChanged && !explicit) {
      if (tr.isUserEvent("input") || tr.isUserEvent("delete")) {
        return null;
      }
      // Clear if an edit touches the interior of the focused span without an
      // explicit setObjectFocus (e.g. drag-resize or undo of drag-resize).
      let interiorEdited = false;
      tr.changes.iterChangedRanges((fromA, toA) => {
        if (fromA < current!.to && toA > current!.from) interiorEdited = true;
      });
      if (interiorEdited) return null;
      const from = tr.changes.mapPos(current.from, 1);
      const to = tr.changes.mapPos(current.to, -1);
      if (from >= to) return null;
      current = { from, to };
    }

    if (!explicit && (tr.selection || tr.docChanged)) {
      if (tr.state.selection.ranges.length !== 1) return null;
      const main = tr.state.selection.main;
      if (!main.empty) return null;
      if (main.head !== current.from && main.head !== current.to) {
        return null;
      }
    }

    return current;
  },
});

/** True when `[from, to]` is the single `image embed` holding `object focus`. */
export function isObjectFocused(
  state: EditorState,
  from: number,
  to: number,
): boolean {
  const focused = state.field(objectFocusField, false);
  return !!focused && focused.from === from && focused.to === to;
}
