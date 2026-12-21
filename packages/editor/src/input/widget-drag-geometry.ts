/**
 * Shared DOM & syntax geometry helpers for Live Preview hybrid widget-drag
 * selection (ADR-0142).
 *
 * Keeps span parsing, frontmatter exclusion, and text-line hit testing in one
 * place so `hybrid-widget-drag.ts` and `pointer-hit.ts` stay aligned.
 */
import type { EditorView } from "@codemirror/view";
import { livePreviewField } from "../preview/live-preview";
import { isWidgetPreviewElement } from "./widget-placement";

export const WIDGET_SPAN_FROM_ATTR = "data-widget-from";
export const WIDGET_SPAN_TO_ATTR = "data-widget-to";
export const WIDGET_SELECTOR = `[${WIDGET_SPAN_FROM_ATTR}][${WIDGET_SPAN_TO_ATTR}]:not([data-widget-placement="preview"])`;
export const BLOCK_FRAME_CLASS = "cm-block-frame";

export interface Span {
  from: number;
  to: number;
}

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function eventTargetElement(event: Event): Element | null {
  const target = event.target;
  if (typeof Element !== "undefined" && target instanceof Element)
    return target;
  if (typeof Node !== "undefined" && target instanceof Node)
    return target.parentElement;
  return null;
}

function elementRect(el: Element): Rect | null {
  try {
    const rect = el.getBoundingClientRect();
    if (
      !Number.isFinite(rect.left) ||
      !Number.isFinite(rect.right) ||
      !Number.isFinite(rect.top) ||
      !Number.isFinite(rect.bottom)
    ) {
      return null;
    }
    return rect;
  } catch {
    return null;
  }
}

function hasVerticalSize(rect: Rect): boolean {
  return rect.bottom > rect.top;
}

function validSpan(view: EditorView, from: number, to: number): Span | null {
  const length = view.state.doc.length;
  if (
    !Number.isFinite(from) ||
    !Number.isFinite(to) ||
    from < 0 ||
    to > length ||
    from >= to
  ) {
    return null;
  }
  return { from, to };
}

function stampedSpan(view: EditorView, el: HTMLElement): Span | null {
  return validSpan(
    view,
    Number(el.getAttribute(WIDGET_SPAN_FROM_ATTR)),
    Number(el.getAttribute(WIDGET_SPAN_TO_ATTR)),
  );
}

function elementPos(view: EditorView, el: HTMLElement): number | null {
  try {
    const pos = view.posAtDOM(el);
    return Number.isFinite(pos) ? pos : null;
  } catch {
    return null;
  }
}

/** Live span of the widget decoration starting at `pos`. The decoration set
 *  is mapped on ordinary edits; the widget instance attached to it is not, so
 *  its own fields are only used for point decorations (beside-source previews,
 *  which the kernel keeps remapped). */
function decorationSpanAt(view: EditorView, pos: number): Span | null {
  const build = view.state.field(livePreviewField, false);
  if (!build) return null;
  const found: Span[] = [];
  build.decorations.between(pos, pos + 1, (from, to, decoration) => {
    if (found.length > 0 || from !== pos || decoration.spec?.widget === undefined) {
      return;
    }
    if (to > from) {
      found.push({ from, to });
      return;
    }
    const widget = decoration.spec.widget as {
      from?: unknown;
      to?: unknown;
    };
    if (
      typeof widget.from === "number" &&
      typeof widget.to === "number" &&
      widget.to > widget.from
    ) {
      found.push({ from: widget.from, to: widget.to });
    }
  });
  return found.length > 0 ? validSpan(view, found[0].from, found[0].to) : null;
}

export function widgetSpan(view: EditorView, el: HTMLElement): Span | null {
  if (isWidgetPreviewElement(el)) return null;
  const stamped = stampedSpan(view, el);
  const from = elementPos(view, el);
  if (from === null) return stamped;
  const live = decorationSpanAt(view, from);
  if (live) return live;
  // No decoration at the element's live start: keep the stamped length but
  // anchor it at the position the DocView reports.
  return stamped
    ? validSpan(view, from, from + (stamped.to - stamped.from))
    : null;
}

export function isFrontmatterElement(el: Element): boolean {
  if (
    el.matches(
      ".cm-frontmatter-properties, .cm-live-frontmatter, .cm-live-frontmatter-fence",
    )
  ) {
    return true;
  }
  if (el.closest(".cm-frontmatter-properties, .cm-live-frontmatter")) {
    return true;
  }
  if (el.querySelector(".cm-frontmatter-properties")) return true;
  const frame = el.closest(`.${BLOCK_FRAME_CLASS}`);
  return !!frame?.querySelector(".cm-frontmatter-properties");
}

export function hasTextOutsideWidgets(line: Element): boolean {
  const stack: Node[] = Array.from(line.childNodes);
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.nodeType === 3) {
      if ((node.nodeValue ?? "").length > 0) return true;
      continue;
    }
    if (node.nodeType !== 1) continue;
    const element = node as Element;
    if (element.matches(WIDGET_SELECTOR)) continue;
    for (const child of Array.from(element.childNodes)) stack.push(child);
  }
  return false;
}

export function pointOnLineText(
  view: EditorView,
  line: HTMLElement,
  event: MouseEvent,
): boolean {
  if (!hasTextOutsideWidgets(line)) return false;
  const { clientX: x, clientY: y } = event;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return true;
  try {
    const range = view.dom.ownerDocument.createRange();
    range.selectNodeContents(line);
    const textRect = range.getBoundingClientRect();
    if (
      textRect &&
      textRect.width > 0 &&
      textRect.height > 0 &&
      Number.isFinite(textRect.left) &&
      Number.isFinite(textRect.right)
    ) {
      return (
        x >= textRect.left - 1 &&
        x <= textRect.right + 1 &&
        y >= textRect.top - 1 &&
        y <= textRect.bottom + 1
      );
    }
  } catch {
    // No Range layout: fall through to the line-rect estimator.
  }
  const lineRect = elementRect(line);
  if (lineRect && hasVerticalSize(lineRect) && lineRect.right > lineRect.left) {
    const text = line.textContent ?? "";
    const fontSize = parseFloat(getComputedStyle(line).fontSize) || 16;
    const estimated = Math.min(
      lineRect.right - lineRect.left,
      text.length * fontSize * 0.6,
    );
    const textRight = lineRect.left + estimated;
    return (
      y >= lineRect.top - 1 &&
      y <= lineRect.bottom + 1 &&
      x >= lineRect.left - 1 &&
      x <= textRight + 1
    );
  }
  return true;
}
