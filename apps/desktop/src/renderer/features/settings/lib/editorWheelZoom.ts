import { getSetting, setSetting } from "./settings-data";
import { showZoomIndicator } from "./zoomIndicatorStore";

export const EDITOR_FONT_SIZE_MIN = 10;
export const EDITOR_FONT_SIZE_MAX = 36;
const WHEEL_DELTA_THRESHOLD = 40;
const ACCUMULATOR_RESET_MS = 250;

export function stepEditorFontSize(delta: number): number {
  const current = getSetting("editorFontSize");
  const next = Math.max(
    EDITOR_FONT_SIZE_MIN,
    Math.min(EDITOR_FONT_SIZE_MAX, Math.round(current + delta)),
  );
  if (next !== current) {
    setSetting("editorFontSize", next);
  }
  showZoomIndicator(`${next}px`);
  return next;
}

function normalizeWheelDeltaY(event: WheelEvent): number {
  if (event.deltaMode === 1) return event.deltaY * 16;
  if (event.deltaMode === 2) return event.deltaY * 100;
  return event.deltaY;
}

/**
 * Attach a window-level Ctrl/Cmd+Wheel listener that adjusts `editorFontSize`
 * only when the pointer is inside a CodeMirror `.cm-editor` element.
 */
export function attachEditorWheelZoom(target: EventTarget = window): () => void {
  let accumulatedDelta = 0;
  let lastWheelAt = 0;

  const onWheel = (rawEvent: Event) => {
    const event = rawEvent as WheelEvent;
    if (!(event.ctrlKey || event.metaKey)) return;
    if (!(event.target instanceof Element) || !event.target.closest(".cm-editor")) {
      return;
    }

    event.preventDefault();
    const delta = normalizeWheelDeltaY(event);
    if (delta === 0) return;

    const now = performance.now();
    if (
      now - lastWheelAt > ACCUMULATOR_RESET_MS ||
      (accumulatedDelta !== 0 && Math.sign(delta) !== Math.sign(accumulatedDelta))
    ) {
      accumulatedDelta = 0;
    }
    lastWheelAt = now;
    accumulatedDelta += delta;

    if (Math.abs(accumulatedDelta) >= WHEEL_DELTA_THRESHOLD) {
      const direction = accumulatedDelta < 0 ? 1 : -1;
      accumulatedDelta = 0;
      stepEditorFontSize(direction);
    }
  };

  target.addEventListener("wheel", onWheel, { passive: false, capture: true });
  return () => {
    target.removeEventListener("wheel", onWheel, { capture: true });
  };
}
