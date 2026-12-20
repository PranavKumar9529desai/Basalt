/**
 * Empty-space and non-interactive-widget marquee selection (ADR-0142).
 *
 * A primary drag past the ~4 px threshold from outer scroller margins, empty
 * canvas below the last line, empty space beside a narrower widget, past the
 * end of a short text line, or a non-interactive widget surface draws a
 * translucent marquee rectangle. Once the rectangle enters the content column
 * it selects the contiguous vertical band `[minFrom, maxTo]` of intersecting
 * body blocks by updating CodeMirror's native selection directly, so
 * delete/copy/cut/replace/undo and the universal widget overlay work through
 * one range. Callouts and fenced code blocks expand atomically; Frontmatter /
 * Properties stays excluded. Live render mode only.
 */
import type { EditorState, Extension } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import {
  EditorView,
  ViewPlugin,
  type PluginValue,
  type ViewUpdate,
} from "@codemirror/view";
import { renderModeFacet } from "../preview/render-mode";
import { outermostCallout } from "../preview/callouts";
import { isBasaltFencedBlockNode } from "../syntax/fenced-blocks";
import {
  MARQUEE_ACTIVE_CLASS,
  MARQUEE_BOX_CLASS,
  MARQUEE_THEME,
} from "./marquee-theme";
import { MarqueeAutoScroller } from "./marquee-autoscroll";

/** Pointer travel before a press becomes a marquee drag. */
export const MARQUEE_DRAG_THRESHOLD = 4;

const SPAN_FROM_ATTR = "data-widget-from";
const SPAN_TO_ATTR = "data-widget-to";
const WIDGET_SELECTOR = `[${SPAN_FROM_ATTR}][${SPAN_TO_ATTR}]`;
const WIDGET_SURFACE_SELECTOR = `${WIDGET_SELECTOR}, .cm-embed-media, .cm-math-inline, .cm-embed-html-card, .cm-remote-image`;
const BLOCK_FRAME_CLASS = "cm-block-frame";
const INTERACTIVE_SELECTOR = [
  "button",
  "input",
  "textarea",
  "select",
  "option",
  "a",
  "summary",
  "label",
  "[contenteditable='true']",
  "[contenteditable='']",
  "[role='button']",
  "[role='checkbox']",
  "[role='link']",
  ".internal-link",
  ".cm-embed-resize-handle",
  ".cm-task-checkbox",
  ".cm-code-flair",
  ".cm-code-btn-toggle",
  ".cm-widget-source",
  ".cm-fold-indicator",
  ".cm-callout-header",
  ".cm-callout-fold",
  ".cm-table-block",
  ".cm-table-container",
  ".cm-dql-result",
  ".cm-task-result",
  ".cm-frontmatter-properties",
  ".cm-code-card",
  ".cm-gutters",
].join(", ");

type Span = { from: number; to: number };
type Rect = { left: number; right: number; top: number; bottom: number };

interface BodyBlock extends Rect, Span {
  from: number;
  to: number;
}

interface ScrollMetrics {
  left: number;
  top: number;
  right: number;
  bottom: number;
  scrollLeft: number;
  scrollTop: number;
}

interface PendingOrigin {
  x: number;
  y: number;
  originScrollX: number;
  originScrollY: number;
  startSelection: { anchor: number; head: number };
  target: Element;
  detail: number;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

function eventTargetElement(event: Event): Element | null {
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

function scrollMetrics(scroll: HTMLElement): ScrollMetrics {
  const rect = elementRect(scroll);
  const left = rect?.left ?? 0;
  const top = rect?.top ?? 0;
  return {
    left,
    top,
    right: rect?.right ?? left,
    bottom: rect?.bottom ?? top,
    scrollLeft: scroll.scrollLeft || 0,
    scrollTop: scroll.scrollTop || 0,
  };
}

/** Convert a viewport (client) rect into the scroller's scroll-space. */
function toScrollSpace(rect: Rect, metrics: ScrollMetrics): Rect {
  return {
    left: rect.left - metrics.left + metrics.scrollLeft,
    right: rect.right - metrics.left + metrics.scrollLeft,
    top: rect.top - metrics.top + metrics.scrollTop,
    bottom: rect.bottom - metrics.top + metrics.scrollTop,
  };
}

function interactiveTarget(
  view: EditorView,
  target: Element,
): Element | null {
  const found = target.closest(INTERACTIVE_SELECTOR);
  if (!found || found === view.contentDOM || found === view.dom) return null;
  return found;
}

function isInteractiveTarget(view: EditorView, target: Element): boolean {
  return interactiveTarget(view, target) !== null;
}

function widgetSpan(view: EditorView, el: HTMLElement): Span | null {
  const from = Number(el.getAttribute(SPAN_FROM_ATTR));
  const to = Number(el.getAttribute(SPAN_TO_ATTR));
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

function isFrontmatterElement(el: Element): boolean {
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
  return !!el.querySelector(".cm-frontmatter-properties");
}

function calloutSpan(
  state: EditorState,
  positions: readonly number[],
): Span | null {
  const length = state.doc.length;
  for (const raw of positions) {
    const pos = Math.max(0, Math.min(length, raw));
    const info = outermostCallout(state, pos);
    if (info) return { from: info.from, to: info.to };
  }
  return null;
}

function fencedSpan(state: EditorState, positions: readonly number[]): Span | null {
  const length = state.doc.length;
  const tree = syntaxTree(state);
  for (const raw of positions) {
    const pos = Math.max(0, Math.min(length, raw));
    let node: SyntaxNode | null = tree.resolveInner(pos, 1);
    if (!node) node = tree.resolveInner(pos, -1);
    for (let current: SyntaxNode | null = node; current; current = current.parent) {
      const name = current.name;
      if (
        name === "FencedCode" ||
        name === "CodeBlock" ||
        isBasaltFencedBlockNode(name)
      ) {
        return { from: current.from, to: current.to };
      }
    }
  }
  return null;
}

function expandAtomicSpan(
  view: EditorView,
  span: Span,
  wantsCallout: boolean,
  wantsFence: boolean,
): Span {
  const state = view.state;
  const probes = [span.from, span.from + 1, Math.max(span.from, span.to - 1)];
  if (wantsCallout) {
    const callout = calloutSpan(state, probes);
    if (callout) return callout;
  }
  if (wantsFence) {
    const fenced = fencedSpan(state, probes);
    if (fenced) return fenced;
  }
  return span;
}

function collectBodyBlocks(view: EditorView): BodyBlock[] {
  const content = view.contentDOM;
  const state = view.state;
  const length = state.doc.length;
  const blocks: BodyBlock[] = [];

  for (const frame of Array.from(
    content.querySelectorAll<HTMLElement>(`.${BLOCK_FRAME_CLASS}`),
  )) {
    if (isFrontmatterElement(frame)) continue;
    const rect = elementRect(frame);
    if (!rect || !hasVerticalSize(rect)) continue;
    const span = widgetSpan(view, frame);
    if (!span) continue;
    const atomic = expandAtomicSpan(view, span, true, false);
    if (atomic.from >= atomic.to) continue;
    blocks.push({
      from: atomic.from,
      to: atomic.to,
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
    });
  }

  for (const line of Array.from(
    content.querySelectorAll<HTMLElement>(".cm-line"),
  )) {
    if (line.closest(`.${BLOCK_FRAME_CLASS}`)) continue;
    if (isFrontmatterElement(line)) continue;
    const rect = elementRect(line);
    if (!rect || !hasVerticalSize(rect)) continue;
    let pos: number;
    try {
      pos = view.posAtDOM(line, 0);
    } catch {
      continue;
    }
    if (!Number.isFinite(pos)) continue;
    const info = state.doc.lineAt(Math.max(0, Math.min(length, pos)));
    const isCallout = line.classList.contains("cm-callout");
    const isCode = line.classList.contains("cm-live-code");
    const base = { from: info.from, to: info.to };
    const atomic = expandAtomicSpan(view, base, isCallout, isCode);
    if (
      !Number.isFinite(atomic.from) ||
      !Number.isFinite(atomic.to) ||
      atomic.from < 0 ||
      atomic.to > length ||
      atomic.from > atomic.to
    ) {
      continue;
    }
    blocks.push({
      from: atomic.from,
      to: atomic.to,
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
    });
  }

  return blocks;
}

function contentColumn(
  view: EditorView,
  blocks: readonly BodyBlock[],
  metrics: ScrollMetrics,
): { left: number; right: number } | null {
  const rect = elementRect(view.contentDOM);
  if (rect && rect.right > rect.left) {
    const inScroll = toScrollSpace(rect, metrics);
    return { left: inScroll.left, right: inScroll.right };
  }
  let left = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  for (const block of blocks) {
    if (block.right <= block.left) continue;
    left = Math.min(left, block.left);
    right = Math.max(right, block.right);
  }
  if (left < right) return { left, right };
  const scroller = elementRect(view.scrollDOM);
  if (scroller && scroller.right > scroller.left) {
    const inScroll = toScrollSpace(scroller, metrics);
    return { left: inScroll.left, right: inScroll.right };
  }
  return null;
}

function hasTextOutsideWidgets(line: Element): boolean {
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

function pointOnLineText(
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

function isTextOriginStart(view: EditorView, event: MouseEvent): boolean {
  const target = eventTargetElement(event);
  if (!target || !view.contentDOM.contains(target)) return false;
  if (target.closest(WIDGET_SURFACE_SELECTOR)) return false;
  if (isInteractiveTarget(view, target)) return false;
  const line = target.closest<HTMLElement>(".cm-line");
  if (!line || !view.contentDOM.contains(line)) return false;
  if (line.closest(WIDGET_SURFACE_SELECTOR)) return false;
  return pointOnLineText(view, line, event);
}

class MarqueeSelectionPlugin implements PluginValue {
  private origin: PendingOrigin | null = null;
  private active = false;
  private replaying = false;
  private box: HTMLElement | null = null;
  private pointer: { clientX: number; clientY: number } | null = null;
  private anchorPos: number | null = null;
  private headPos: number | null = null;
  private dragForward: boolean | null = null;
  private readonly autoScroller: MarqueeAutoScroller;
  private readonly win: Window;
  private destroyed = false;

  constructor(readonly view: EditorView) {
    const doc = view.dom.ownerDocument;
    this.win = doc.defaultView ?? window;
    this.autoScroller = new MarqueeAutoScroller(view, () => {
      this.refreshActiveMarquee();
    });
    view.dom.addEventListener("mousedown", this.onMouseDown, true);
    this.win.addEventListener("mousemove", this.onMouseMove, true);
    this.win.addEventListener("mouseup", this.onMouseUp, true);
    this.win.addEventListener("pointerup", this.onPointerUp, true);
    this.win.addEventListener("pointercancel", this.onPointerCancel, true);
    this.win.addEventListener("keydown", this.onKeyDown, true);
    this.win.addEventListener("dragstart", this.onDragStart, true);
    this.win.addEventListener("blur", this.onBlur);
    view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
  }

  private readonly onMouseDown = (event: MouseEvent): void => {
    if (this.replaying) return;
    this.endDrag();
    if (event.button !== 0 || event.detail > 1) return;
    if (this.view.state.facet(renderModeFacet) !== "live") return;
    const target = eventTargetElement(event);
    if (!target || !this.view.scrollDOM.contains(target)) return;
    if (isInteractiveTarget(this.view, target)) return;
    if (isTextOriginStart(this.view, event)) return;

    const main = this.view.state.selection.main;
    const x = Number.isFinite(event.clientX) ? event.clientX : 0;
    const y = Number.isFinite(event.clientY) ? event.clientY : 0;
    const metrics = scrollMetrics(this.view.scrollDOM);
    this.origin = {
      x,
      y,
      originScrollX: x - metrics.left + metrics.scrollLeft,
      originScrollY: y - metrics.top + metrics.scrollTop,
      startSelection: { anchor: main.anchor, head: main.head },
      target,
      detail: event.detail,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
    };
    // Defer the press until we know whether it becomes a marquee drag. The
    // widget/editor handlers (HTML card reveal, CodeMirror caret placement,
    // hybrid text drag) replay on mouseup for a sub-threshold click.
    event.preventDefault();
    event.stopPropagation();
  };

  private readonly onMouseMove = (event: MouseEvent): void => {
    const origin = this.origin;
    if (!origin || this.destroyed) return;
    if (this.view.state.facet(renderModeFacet) !== "live") {
      this.endDrag();
      return;
    }
    if (!this.active) {
      const dx = event.clientX - origin.x;
      const dy = event.clientY - origin.y;
      if (
        !Number.isFinite(dx) ||
        !Number.isFinite(dy) ||
        Math.hypot(dx, dy) < MARQUEE_DRAG_THRESHOLD
      ) {
        return;
      }
      this.beginDrag();
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    const clientX = Number.isFinite(event.clientX)
      ? event.clientX
      : origin.x;
    const clientY = Number.isFinite(event.clientY)
      ? event.clientY
      : origin.y;
    this.pointer = { clientX, clientY };
    this.refreshActiveMarquee();
    this.autoScroller.updatePointer(clientY);
  };

  private readonly onMouseUp = (event: MouseEvent): void => {
    const origin = this.origin;
    if (!origin) return;
    if (this.active) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      this.endDrag();
      return;
    }
    this.endDrag();
    this.replayMouseDown(origin);
  };

  private readonly onPointerUp = (): void => {
    if (!this.origin) return;
    this.autoScroller.stop();
    if (this.active) this.endDrag();
  };

  private readonly onPointerCancel = (): void => {
    this.autoScroller.stop();
    if (this.origin) this.endDrag();
  };

  private readonly onScroll = (): void => {
    if (!this.active || this.destroyed) return;
    this.refreshActiveMarquee();
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || !this.origin) return;
    if (this.active) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      this.cancelDrag(true);
      return;
    }
    this.endDrag();
  };

  private readonly onDragStart = (event: DragEvent): void => {
    if (this.destroyed) return;
    if (this.view.state.facet(renderModeFacet) !== "live") return;
    if (this.active) {
      event.preventDefault();
      return;
    }
    const target = eventTargetElement(event);
    if (!target || !this.view.scrollDOM.contains(target)) return;
    if (isInteractiveTarget(this.view, target)) return;
    if (target.closest(WIDGET_SURFACE_SELECTOR)) event.preventDefault();
  };

  private readonly onBlur = (): void => {
    this.endDrag();
  };

  private beginDrag(): void {
    this.active = true;
    this.pointer = null;
    this.resetDocumentTracking();
    this.view.focus();
    this.view.scrollDOM.classList.add(MARQUEE_ACTIVE_CLASS);
    if (!this.box) {
      const box = this.view.dom.ownerDocument.createElement("div");
      box.className = MARQUEE_BOX_CLASS;
      box.setAttribute("aria-hidden", "true");
      this.view.scrollDOM.appendChild(box);
      this.box = box;
    }
    try {
      this.win.getSelection()?.removeAllRanges();
    } catch {
      // No native selection in this environment.
    }
  }

  private resetDocumentTracking(): void {
    this.anchorPos = null;
    this.headPos = null;
    this.dragForward = null;
  }

  private refreshActiveMarquee(): void {
    const origin = this.origin;
    const pointer = this.pointer;
    if (!origin || !pointer || !this.active || this.destroyed) return;
    const metrics = scrollMetrics(this.view.scrollDOM);
    const pointerScrollX =
      pointer.clientX - metrics.left + metrics.scrollLeft;
    const pointerScrollY =
      pointer.clientY - metrics.top + metrics.scrollTop;
    const rect: Rect = {
      left: Math.min(origin.originScrollX, pointerScrollX),
      right: Math.max(origin.originScrollX, pointerScrollX),
      top: Math.min(origin.originScrollY, pointerScrollY),
      bottom: Math.max(origin.originScrollY, pointerScrollY),
    };
    this.paintBox(rect);
    this.applyMarquee(origin, rect, pointerScrollY, metrics);
  }

  private paintBox(rect: Rect): void {
    if (!this.box) return;
    this.box.style.left = `${rect.left}px`;
    this.box.style.top = `${rect.top}px`;
    this.box.style.width = `${Math.max(0, rect.right - rect.left)}px`;
    this.box.style.height = `${Math.max(0, rect.bottom - rect.top)}px`;
  }

  private applyMarquee(
    origin: PendingOrigin,
    rect: Rect,
    pointerScrollY: number,
    metrics: ScrollMetrics,
  ): void {
    const viewportBlocks = collectBodyBlocks(this.view);
    const blocks = viewportBlocks.map((block) => {
      const inScroll = toScrollSpace(block, metrics);
      return {
        from: block.from,
        to: block.to,
        left: inScroll.left,
        right: inScroll.right,
        top: inScroll.top,
        bottom: inScroll.bottom,
      };
    });
    const column = contentColumn(this.view, blocks, metrics);
    const entered =
      !!column && rect.right >= column.left && rect.left <= column.right;
    if (!entered) {
      this.resetDocumentTracking();
      this.clearAppliedSelection();
      return;
    }
    let visibleFrom = Number.POSITIVE_INFINITY;
    let visibleTo = Number.NEGATIVE_INFINITY;
    let hitCount = 0;
    for (const block of blocks) {
      if (block.bottom <= rect.top || block.top >= rect.bottom) continue;
      hitCount++;
      if (block.from < visibleFrom) visibleFrom = block.from;
      if (block.to > visibleTo) visibleTo = block.to;
    }
    if (
      hitCount === 0 ||
      !Number.isFinite(visibleFrom) ||
      !Number.isFinite(visibleTo) ||
      visibleTo <= visibleFrom
    ) {
      this.resetDocumentTracking();
      this.clearAppliedSelection();
      return;
    }

    // Anchor the marquee origin in document coordinates. Blocks that scroll
    // out of CodeMirror's virtualized viewport stay selected because the range
    // runs from the persisted origin-side anchor to the current pointer-side
    // head, with atomic callout/fence spans expanded while still mounted.
    const forward = pointerScrollY >= origin.originScrollY;
    if (this.dragForward !== forward) {
      this.dragForward = forward;
      this.anchorPos = forward ? visibleFrom : visibleTo;
    } else if (this.anchorPos === null) {
      this.anchorPos = forward ? visibleFrom : visibleTo;
    }
    this.headPos = forward ? visibleTo : visibleFrom;
    const anchorPos = this.anchorPos;
    const headPos = this.headPos;
    const from = Math.min(anchorPos, headPos);
    const to = Math.max(anchorPos, headPos);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
      this.clearAppliedSelection();
      return;
    }
    const upward = !forward;
    const anchor = upward ? to : from;
    const head = upward ? from : to;
    const state = this.view.state;
    const main = state.selection.main;
    if (
      state.selection.ranges.length === 1 &&
      main.anchor === anchor &&
      main.head === head
    ) {
      return;
    }
    this.view.dispatch({
      selection: { anchor, head },
      userEvent: "select.pointer",
    });
  }

  private clearAppliedSelection(): void {
    const origin = this.origin;
    if (!origin) return;
    const pos = origin.startSelection.head;
    const state = this.view.state;
    const main = state.selection.main;
    if (state.selection.ranges.length === 1 && main.anchor === pos && main.head === pos) {
      return;
    }
    this.view.dispatch({
      selection: { anchor: pos, head: pos },
      userEvent: "select.pointer",
    });
  }

  private replayMouseDown(origin: PendingOrigin): void {
    if (!origin.target.isConnected) return;
    this.view.focus();
    this.replaying = true;
    try {
      origin.target.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: 1,
          detail: origin.detail,
          clientX: origin.x,
          clientY: origin.y,
          ctrlKey: origin.ctrlKey,
          shiftKey: origin.shiftKey,
          altKey: origin.altKey,
          metaKey: origin.metaKey,
        }),
      );
    } finally {
      this.replaying = false;
    }
  }

  private cancelDrag(restore: boolean): void {
    const origin = this.origin;
    if (!origin) {
      this.endDrag();
      return;
    }
    if (restore && this.active) {
      const { anchor, head } = origin.startSelection;
      const main = this.view.state.selection.main;
      if (main.anchor !== anchor || main.head !== head) {
        this.view.dispatch({
          selection: { anchor, head },
          userEvent: "select.pointer",
        });
      }
    }
    this.endDrag();
  }

  private endDrag(): void {
    this.autoScroller.stop();
    this.origin = null;
    this.active = false;
    this.pointer = null;
    this.resetDocumentTracking();
    this.view.scrollDOM.classList.remove(MARQUEE_ACTIVE_CLASS);
    this.box?.remove();
    this.box = null;
  }

  update(update: ViewUpdate): void {
    if (
      this.origin &&
      update.startState.facet(renderModeFacet) !== "live"
    ) {
      this.endDrag();
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.autoScroller.destroy();
    this.endDrag();
    this.view.dom.removeEventListener("mousedown", this.onMouseDown, true);
    this.win.removeEventListener("mousemove", this.onMouseMove, true);
    this.win.removeEventListener("mouseup", this.onMouseUp, true);
    this.win.removeEventListener("pointerup", this.onPointerUp, true);
    this.win.removeEventListener("pointercancel", this.onPointerCancel, true);
    this.win.removeEventListener("keydown", this.onKeyDown, true);
    this.win.removeEventListener("dragstart", this.onDragStart, true);
    this.win.removeEventListener("blur", this.onBlur);
    this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
  }
}

const marqueeSelectionPlugin = ViewPlugin.fromClass(MarqueeSelectionPlugin);

export const marqueeSelectionExtension: Extension = [
  MARQUEE_THEME,
  marqueeSelectionPlugin,
];
