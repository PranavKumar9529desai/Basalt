/**
 * Composition (IME) state for the preview engine and the insert gate.
 *
 * A `StateField` cannot read `view.composing`, so the DOM composition events
 * mirror it into state, exactly like `pointerHold`. While composing, a
 * decoration rebuild would mutate the DOM under the IME; the engine maps its
 * ranges instead and rebuilds once composition ends. This module is the one
 * canonical source: `insertGateExtensions` mounts the same extension for
 * standalone editors, and CM deduplicates the field by identity.
 */
import { StateEffect, StateField } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

export const setComposing = StateEffect.define<boolean>();

export const compositionField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setComposing)) return effect.value;
    }
    return value;
  },
});

const compositionEvents = EditorView.domEventHandlers({
  compositionstart(_event, view) {
    if (!view.state.field(compositionField)) {
      view.dispatch({ effects: setComposing.of(true) });
    }
    return false;
  },
  compositionend(_event, view) {
    if (view.state.field(compositionField)) {
      view.dispatch({ effects: setComposing.of(false) });
    }
    return false;
  },
});

export const compositionExtension = [compositionField, compositionEvents];
