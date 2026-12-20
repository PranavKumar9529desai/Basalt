import { WIDGET_SELECTION_CLASS } from "../../src/input/widget-selection-overlay";

/** True when a widget DOM element currently displays the universal selection overlay. */
export function isSelected(el: Element | null): boolean {
  return (
    !!el &&
    el.classList.contains(WIDGET_SELECTION_CLASS) &&
    el.getAttribute("data-widget-selected") === "true"
  );
}
