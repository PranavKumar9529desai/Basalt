import { StateEffect, StateField } from "@codemirror/state";
import { EditorView, ViewPlugin, type PluginValue } from "@codemirror/view";
import { DisposableStore } from "@workspace/utils";

/**
 * StateEffect to set pointer hold state.
 * While primary mouse button is held down (mousedown -> mouseup), active-line
 * syntax expansion is deferred to prevent mid-gesture horizontal text shifts.
 */
export const setPointerHold = StateEffect.define<boolean>();

/**
 * StateField tracking whether pointer hold is currently active.
 */
export const pointerHoldField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setPointerHold)) return e.value;
    }
    return value;
  },
});

class PointerHoldTracker implements PluginValue {
  private view: EditorView;
  private readonly disposables = new DisposableStore();
  private onWindowMouseUp: (event: MouseEvent) => void;
  private onWindowBlur: () => void;

  constructor(view: EditorView) {
    this.view = view;

    this.onWindowMouseUp = (event: MouseEvent) => {
      if (event.button === 0 || event.buttons === 0) {
        try {
          if (this.view.state?.field(pointerHoldField, false)) {
            this.view.dispatch({ effects: setPointerHold.of(false) });
          }
        } catch {
          // View may have been destroyed or unmounted
        }
      }
    };

    this.onWindowBlur = () => {
      try {
        if (this.view.state?.field(pointerHoldField, false)) {
          this.view.dispatch({ effects: setPointerHold.of(false) });
        }
      } catch {
        // View may have been destroyed or unmounted
      }
    };

    this.disposables.addEventListener(
      window,
      "mouseup",
      this.onWindowMouseUp,
      true,
    );
    this.disposables.addEventListener(window, "blur", this.onWindowBlur);
  }

  destroy(): void {
    this.disposables.dispose();
  }
}

const pointerHoldDomHandlers = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (event.button === 0) {
      if (!view.state.field(pointerHoldField, false)) {
        view.dispatch({ effects: setPointerHold.of(true) });
      }
    }
    return false;
  },
});

const pointerHoldPlugin = ViewPlugin.fromClass(PointerHoldTracker);

export const pointerHoldExtension = [
  pointerHoldField,
  pointerHoldDomHandlers,
  pointerHoldPlugin,
];
