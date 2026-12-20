/**
 * Hybrid text-origin drag selection across block widgets (ADR-0142).
 *
 * A primary drag that starts in text characters keeps CodeMirror's native
 * character anchor. When the pointer crosses a block widget — including
 * `events: "own"` widgets the editor's DOM handlers ignore — the selection
 * extends over the widget's full raw Markdown span, and the universal widget
 * selection overlay paints it. Moving back to text shrinks the range again.
 *
 * Live render mode only. Source mode leaves native text selection alone;
 * reading mode does not install this extension.
 */
import type { Extension } from "@codemirror/state";
import {
  EditorView,
  ViewPlugin,
  type PluginValue,
  type ViewUpdate,
} from "@codemirror/view";
import { DisposableStore } from "@workspace/utils";
import { renderModeFacet } from "../preview/render-mode";
import {
  WIDGET_SELECTOR,
  eventTargetElement,
  hasTextOutsideWidgets,
  isFrontmatterElement,
  pointOnLineText,
  widgetSpan,
  type Span,
} from "./widget-drag-geometry";

/** Class on the scroller root while a hybrid text-origin drag is active. */
export const HYBRID_WIDGET_DRAG_CLASS = "cm-hybrid-widget-drag";

const INTERACTIVE_SELECTOR =
  "button, input, textarea, select, option, [contenteditable='true'], [contenteditable=''], [role='button'], .cm-embed-resize-handle";

const USER_SELECT_NONE = {
  userSelect: "none",
  WebkitUserSelect: "none",
} as const;

const HYBRID_WIDGET_DRAG_THEME = EditorView.baseTheme({
  [`.${HYBRID_WIDGET_DRAG_CLASS} .cm-block-frame`]: USER_SELECT_NONE,
  [`.${HYBRID_WIDGET_DRAG_CLASS} .cm-block-frame *`]: USER_SELECT_NONE,
  [`.${HYBRID_WIDGET_DRAG_CLASS} ${WIDGET_SELECTOR}`]: USER_SELECT_NONE,
  [`.${HYBRID_WIDGET_DRAG_CLASS} ${WIDGET_SELECTOR} *`]: USER_SELECT_NONE,
});

interface WidgetTarget {
  el: HTMLElement;
  span: Span;
  excluded: boolean;
}

type PointerHit =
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

function posAtEvent(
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

function startTargetElement(
  view: EditorView,
  event: MouseEvent,
): Element | null {
  const direct = eventTargetElement(event);
  if (
    direct &&
    direct !== view.contentDOM &&
    view.contentDOM.contains(direct)
  ) {
    return direct;
  }
  const doc = view.dom.ownerDocument;
  if (typeof doc.elementFromPoint === "function") {
    try {
      const hit = doc.elementFromPoint(event.clientX, event.clientY);
      if (hit && view.contentDOM.contains(hit)) return hit;
    } catch {
      // No layout hit-testing in this environment.
    }
  }
  return direct;
}

function isTextStart(view: EditorView, event: MouseEvent): boolean {
  const target = startTargetElement(view, event);
  if (!target || !view.contentDOM.contains(target)) return false;
  if (target.closest(WIDGET_SELECTOR)) return false;
  const interactive = target.closest(INTERACTIVE_SELECTOR);
  if (interactive && interactive !== view.contentDOM) return false;
  const line = target.closest<HTMLElement>(".cm-line");
  if (!line || !view.contentDOM.contains(line)) return false;
  if (line.closest(WIDGET_SELECTOR)) return false;
  if (!hasTextOutsideWidgets(line)) return false;
  return pointOnLineText(view, line, event);
}

function resolveHit(view: EditorView, event: MouseEvent): PointerHit | null {
  const widget = widgetTargetAtEvent(view, event);
  if (widget) {
    return {
      kind: widget.excluded ? "excluded" : "widget",
      ...widget,
    };
  }
  const pos = posAtEvent(view, event);
  if (!pos) return null;
  const atPos = widgetTargetContainingPos(view, pos.pos);
  if (atPos) {
    return {
      kind: atPos.excluded ? "excluded" : "widget",
      ...atPos,
    };
  }
  return { kind: "text", pos: pos.pos };
}

function headForHit(hit: PointerHit, anchor: number): number {
  if (hit.kind === "text") return hit.pos;
  const { from, to } = hit.span;
  if (hit.kind === "excluded") {
    if (anchor <= from) return from;
    if (anchor >= to) return to;
    return anchor;
  }
  if (anchor <= from) return to;
  if (anchor >= to) return from;
  return anchor < (from + to) / 2 ? from : to;
}

class HybridWidgetDragPlugin implements PluginValue {
  private dragAnchor: number | null = null;
  private crossedWidget = false;
  private readonly disposables = new DisposableStore();
  private destroyed = false;

  constructor(readonly view: EditorView) {
    const win = view.dom.ownerDocument.defaultView ?? window;
    this.disposables.addEventListener(win, "mousemove", this.onMouseMove, true);
    this.disposables.addEventListener(
      win,
      "mouseup",
      this.onMouseUpCapture,
      true,
    );
    this.disposables.addEventListener(win, "mouseup", this.onWinMouseUp, false);
    this.disposables.addEventListener(win, "blur", this.onBlur);
  }

  onMouseDown(event: MouseEvent): boolean {
    if (event.button !== 0) return false;
    if (event.detail > 1) return false;
    if (this.view.state.facet(renderModeFacet) !== "live") return false;
    if (!isTextStart(this.view, event)) return false;
    const start = posAtEvent(this.view, event);
    const startPos = start?.pos ?? this.view.state.selection.main.head;
    const anchor = event.shiftKey
      ? this.view.state.selection.main.anchor
      : startPos;
    this.dragAnchor = anchor;
    this.crossedWidget = false;
    this.view.scrollDOM.classList.add(HYBRID_WIDGET_DRAG_CLASS);
    return false;
  }

  private readonly onMouseMove = (event: MouseEvent): void => {
    const hit = this.activeHit(event);
    if (!hit) return;
    if (hit.kind === "widget" || hit.kind === "excluded") {
      this.crossedWidget = true;
    }
    if (!this.crossedWidget) {
      // Pure-text drag: let CodeMirror's native drag & edge scrolling run.
      return;
    }
    this.applySelection(hit, event);
    event.stopPropagation();
  };

  private readonly onMouseUpCapture = (event: MouseEvent): void => {
    if (event.bubbles) return;
    this.finishAt(event);
  };

  private readonly onWinMouseUp = (event: MouseEvent): void => {
    this.finishAt(event);
  };

  private readonly onBlur = (): void => {
    this.endDrag();
  };

  private activeHit(event: MouseEvent): PointerHit | null {
    if (this.dragAnchor === null) return null;
    if (this.destroyed || this.view.state.facet(renderModeFacet) !== "live") {
      this.endDrag();
      return null;
    }
    return resolveHit(this.view, event);
  }

  private applySelection(hit: PointerHit, event: MouseEvent): void {
    const anchor = this.dragAnchor;
    if (anchor === null) return;
    if (event.button !== 0 && event.button !== undefined && event.button > 0) {
      return;
    }
    const head = headForHit(hit, anchor);
    const main = this.view.state.selection.main;
    if (
      this.view.state.selection.ranges.length === 1 &&
      main.anchor === anchor &&
      main.head === head
    ) {
      return;
    }
    this.view.dispatch({
      selection: { anchor, head },
      scrollIntoView: true,
      userEvent: "select.pointer",
    });
  }

  private finishAt(event: MouseEvent): void {
    if (this.dragAnchor === null) return;
    if (event.type === "mouseup" && event.button !== 0 && event.buttons !== 0) {
      return;
    }
    const hit = this.activeHit(event);
    if (hit && (this.crossedWidget || hit.kind !== "text")) {
      this.applySelection(hit, event);
    }
    this.endDrag();
  }

  private endDrag(): void {
    this.dragAnchor = null;
    this.crossedWidget = false;
    this.view.scrollDOM.classList.remove(HYBRID_WIDGET_DRAG_CLASS);
  }

  update(update: ViewUpdate): void {
    if (this.dragAnchor === null) return;
    if (update.startState.facet(renderModeFacet) !== "live") {
      this.endDrag();
      return;
    }
    if (update.docChanged) {
      this.dragAnchor = update.changes.mapPos(this.dragAnchor, 1);
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.endDrag();
    this.disposables.dispose();
  }
}

const hybridWidgetDragPlugin = ViewPlugin.fromClass(HybridWidgetDragPlugin, {
  eventHandlers: {
    mousedown(event) {
      return this.onMouseDown(event);
    },
  },
});

export const hybridWidgetDragExtension: Extension = [
  HYBRID_WIDGET_DRAG_THEME,
  hybridWidgetDragPlugin,
];
