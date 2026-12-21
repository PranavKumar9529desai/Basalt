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

/**
 * Raise the pointer-hold gate for `view`. Idempotent, and a no-op when the
 * pointer-hold extension is not part of the state.
 */
export function beginPointerHold(view: EditorView): void {
  if (view.state.field(pointerHoldField, false)) return;
  view.dispatch({ effects: setPointerHold.of(true) });
}

/**
 * Lower the pointer-hold gate for `view`. Safe to call from any gesture
 * owner, at any mount order, and while the view is being destroyed.
 */
export function endPointerHold(view: EditorView): void {
  try {
    if (!view.state.field(pointerHoldField, false)) return;
    view.dispatch({ effects: setPointerHold.of(false) });
  } catch {
    // View may be mid-destroy or already unmounted.
  }
}

class PointerHoldTracker implements PluginValue {
  private readonly disposables = new DisposableStore();

  constructor(readonly view: EditorView) {
    const win = view.dom.ownerDocument.defaultView ?? window;
    const release = () => endPointerHold(view);
    this.disposables.addEventListener(win, "mouseup", release, true);
    this.disposables.addEventListener(win, "pointercancel", release, true);
    this.disposables.addEventListener(win, "blur", release);
  }

  destroy(): void {
    this.disposables.dispose();
    endPointerHold(this.view);
  }
}

const pointerHoldDomHandlers = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (event.button === 0) beginPointerHold(view);
    return false;
  },
});

const pointerHoldPlugin = ViewPlugin.fromClass(PointerHoldTracker);

export const pointerHoldExtension = [
  pointerHoldField,
  pointerHoldDomHandlers,
  pointerHoldPlugin,
];
