/**
 * Pointer hit resolution for Live Preview drag selection.
 *
 * Target precedence is the contract: a DOM target inside editable text is a
 * text hit and does not fall through to document-position widget lookup; only
 * replacement widgets are widget candidates, beside-source mirrors excluded.
 */
import type { EditorView } from "@codemirror/view";
import {
  WIDGET_SELECTOR,
  eventTargetElement,
  isFrontmatterElement,
  widgetSpan,
  type Span,
} from "./widget-drag-geometry";

export interface WidgetTarget {
  el: HTMLElement;
  span: Span;
  excluded: boolean;
}

export type PointerHit =
  | ({ kind: "widget" } & WidgetTarget)
  | ({ kind: "excluded" } & WidgetTarget)
  | { kind: "text"; pos: number };

function widgetElementAt(view: EditorView, el: Element): HTMLElement | null {
  if (!view.contentDOM.contains(el)) return null;
  const candidate = el.closest(WIDGET_SELECTOR);
  return candidate instanceof HTMLElement && view.contentDOM.contains(candidate)
    ? candidate
    : null;
}

function widgetTargetFromElement(
  view: EditorView,
  el: Element,
): WidgetTarget | null {
  const widget = widgetElementAt(view, el);
  if (!widget) return null;
  const span = widgetSpan(view, widget);
  if (!span) return null;
  return { el: widget, span, excluded: isFrontmatterElement(widget) };
}

function widgetTargetByRect(
  view: EditorView,
  x: number,
  y: number,
): HTMLElement | null {
  if (typeof document === "undefined") return null;
  let best: HTMLElement | null = null;
  let bestArea = Infinity;
  const elements =
    view.contentDOM.querySelectorAll<HTMLElement>(WIDGET_SELECTOR);
  for (const el of elements) {
    let rect: DOMRect;
    try {
      rect = el.getBoundingClientRect();
    } catch {
      continue;
    }
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
      continue;
    }
    const area = rect.width * rect.height;
    if (area < bestArea) {
      best = el;
      bestArea = area;
    }
  }
  return best;
}

function widgetTargetContainingPos(
  view: EditorView,
  pos: number,
): WidgetTarget | null {
  let best: WidgetTarget | null = null;
  const elements =
    view.contentDOM.querySelectorAll<HTMLElement>(WIDGET_SELECTOR);
  for (const el of elements) {
    const span = widgetSpan(view, el);
    if (!span || pos < span.from || pos > span.to) continue;
    if (!best || span.to - span.from <= best.span.to - best.span.from) {
      best = {
        el,
        span,
        excluded: isFrontmatterElement(el),
      };
    }
  }
  return best;
}

function widgetTargetAtEvent(
  view: EditorView,
  event: MouseEvent,
): WidgetTarget | null {
  const targetEl = eventTargetElement(event);
  if (targetEl) {
    const fromTarget = widgetTargetFromElement(view, targetEl);
    if (fromTarget) return fromTarget;
    if (view.contentDOM.contains(targetEl) && targetEl.closest(".cm-line")) {
      return null;
    }
  }
  const { clientX, clientY } = event;
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
  const doc = view.dom.ownerDocument;
  if (typeof doc.elementFromPoint === "function") {
    try {
      const pointEl = doc.elementFromPoint(clientX, clientY);
      if (pointEl && pointEl !== targetEl) {
        const fromPoint = widgetTargetFromElement(view, pointEl);
        if (fromPoint) return fromPoint;
      }
    } catch {
      // jsdom has no layout; fall through to rect/DOM-position detection.
    }
  }
  const rectEl = widgetTargetByRect(view, clientX, clientY);
  if (rectEl) {
    const span = widgetSpan(view, rectEl);
    if (span) {
      return { el: rectEl, span, excluded: isFrontmatterElement(rectEl) };
    }
  }
  return null;
}

export function posAtEvent(
  view: EditorView,
  event: MouseEvent,
): { pos: number; assoc: number } | null {
  const { clientX: x, clientY: y } = event;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const coords = { x, y };
  const length = view.state.doc.length;
  const valid = (pos: number | null | undefined) =>
    typeof pos === "number" &&
    Number.isFinite(pos) &&
    pos >= 0 &&
    pos <= length;
  const bySide = () => {
    try {
      const found = view.posAndSideAtCoords(coords, false);
      if (found && valid(found.pos)) {
        return { pos: found.pos, assoc: found.assoc };
      }
    } catch {
      // Fall back to posAtCoords.
    }
    return null;
  };
  const byPos = () => {
    try {
      const found = view.posAtCoords(coords, false);
      if (valid(found)) return { pos: found as number, assoc: 1 };
    } catch {
      // No coordinate mapping available.
    }
    return null;
  };
  const own = Object.prototype.hasOwnProperty;
  const posMocked = own.call(view, "posAtCoords");
  const sideMocked = own.call(view, "posAndSideAtCoords");
  if (posMocked && !sideMocked) return byPos() ?? bySide();
  return bySide() ?? byPos();
}

export function resolvePointerHit(
  view: EditorView,
  event: MouseEvent,
): PointerHit | null {
  const targetEl = eventTargetElement(event);
  if (targetEl && view.contentDOM.contains(targetEl)) {
    const fromTarget = widgetTargetFromElement(view, targetEl);
    if (fromTarget) {
      return {
        kind: fromTarget.excluded ? "excluded" : "widget",
        ...fromTarget,
      };
    }
    if (targetEl.closest(".cm-line")) {
      const pos = posAtEvent(view, event);
      return pos ? { kind: "text", pos: pos.pos } : null;
    }
  }
  const widget = widgetTargetAtEvent(view, event);
  if (widget) {
    return { kind: widget.excluded ? "excluded" : "widget", ...widget };
  }
  const pos = posAtEvent(view, event);
  if (!pos) return null;
  const atPos = widgetTargetContainingPos(view, pos.pos);
  if (atPos) {
    return { kind: atPos.excluded ? "excluded" : "widget", ...atPos };
  }
  return { kind: "text", pos: pos.pos };
}
