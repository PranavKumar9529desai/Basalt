/**
 * Kernel widget-frame placement contract.
 *
 * A replacement widget owns the raw source span it renders; a beside-source
 * preview is a non-selectable mirror anchored below the source line. Pointer
 * geometry reads this contract so mirrors stay out of widget
 * hit-testing or selection spans.
 */
export const WIDGET_PLACEMENT_ATTR = "data-widget-placement";

export type WidgetPlacement = "replace" | "preview";

export function setWidgetPlacement(
  el: HTMLElement,
  placement: WidgetPlacement,
): void {
  el.dataset.widgetPlacement = placement;
}

export function isWidgetPreviewElement(el: Element): boolean {
  return el.closest(`[${WIDGET_PLACEMENT_ATTR}="preview"]`) !== null;
}
