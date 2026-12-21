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
import type { Extension } from "@codemirror/state";
import {
  EditorView,
  ViewPlugin,
  type PluginValue,
  type ViewUpdate,
} from "@codemirror/view";
import { DisposableStore } from "@workspace/utils";
import { controllers } from "../block-widgets/controller";
import { renderModeFacet } from "../preview/render-mode";
import { beginPointerHold, endPointerHold } from "../preview/pointer-hold";
import {
  MARQUEE_ACTIVE_CLASS,
  MARQUEE_BOX_CLASS,
  MARQUEE_THEME,
} from "./marquee-theme";
import { MarqueeAutoScroller } from "./marquee-autoscroll";
import {
  BLOCK_FRAME_CLASS,
  WIDGET_SELECTOR,
  collectBodyBlocks,
  contentColumn,
  eventTargetElement,
  marginClickPos,
  pointOnLineText,
  scrollMetrics,
  toScrollSpace,
  type Rect,
  type ScrollMetrics,
} from "./widget-drag-geometry";

/** Pointer travel before a press becomes a marquee drag. */
export const MARQUEE_DRAG_THRESHOLD = 4;

const WIDGET_SURFACE_SELECTOR = `${WIDGET_SELECTOR}, .cm-embed-media, .cm-math-inline, .cm-embed-html-card, .cm-remote-image`;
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

interface PendingOrigin {
  x: number;
  y: number;
  originScrollX: number;
  originScrollY: number;
  startSelection: { anchor: number; head: number };
  target: Element;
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

/** A beside-source preview owns its press: the controller maps it to "select
 *  the source" (`bindPreviewClick`), so marquee capture leaves the mousedown
 *  for that handler. */
function isBesideSourcePreview(target: Element): boolean {
  const frame = target.closest<HTMLElement>(`.${BLOCK_FRAME_CLASS}`);
  if (!frame) return false;
  return controllers.get(frame)?.descriptor.source.revealed === true;
}

/** True when a sub-threshold press lands inside an already-selected selectable
 *  widget. That widget's own `click` handler owns the gesture (media selects on
 *  the first click and opens the viewer on the second), so collapsing the
 *  selection here would make `isSelected()` false before `click` runs. */
function selectedWidgetOwnsClick(
  view: EditorView,
  target: Element,
): boolean {
  const frame = target.closest<HTMLElement>(`.${BLOCK_FRAME_CLASS}`);
  if (!frame) return false;
  const controller = controllers.get(frame);
  if (!controller?.descriptor.spec.selectable) return false;
  const { from, to } = controller.descriptor.span;
  if (from >= to) return false;
  return view.state.selection.ranges.some(
    (range) => !range.empty && range.from < to && range.to > from,
  );
}

class MarqueeSelectionPlugin implements PluginValue {
  private origin: PendingOrigin | null = null;
  private active = false;
  private suppressNextMouseUp = false;
  private box: HTMLElement | null = null;
  private pointer: { clientX: number; clientY: number } | null = null;
  private anchorPos: number | null = null;
  private headPos: number | null = null;
  private dragForward: boolean | null = null;
  private readonly autoScroller: MarqueeAutoScroller;
  private readonly disposables = new DisposableStore();
  private destroyed = false;

  constructor(readonly view: EditorView) {
    const win = view.dom.ownerDocument.defaultView ?? window;
    this.autoScroller = new MarqueeAutoScroller(view, () => {
      this.refreshActiveMarquee();
    });
    this.disposables.addEventListener(
      view.dom,
      "mousedown",
      this.onMouseDown,
      true,
    );
    this.disposables.addEventListener(win, "mousemove", this.onMouseMove, true);
    this.disposables.addEventListener(win, "mouseup", this.onMouseUp, true);
    this.disposables.addEventListener(win, "pointerup", this.onPointerUp, true);
    this.disposables.addEventListener(
      win,
      "pointercancel",
      this.onPointerCancel,
      true,
    );
    this.disposables.addEventListener(win, "keydown", this.onKeyDown, true);
    this.disposables.addEventListener(win, "dragstart", this.onDragStart, true);
    this.disposables.addEventListener(win, "blur", this.onBlur);
    this.disposables.addEventListener(view.scrollDOM, "scroll", this.onScroll, {
      passive: true,
    });
  }

  private readonly onMouseDown = (event: MouseEvent): void => {
    this.suppressNextMouseUp = false;
    this.endDrag();
    if (event.button !== 0 || event.detail > 1) return;
    if (this.view.state.facet(renderModeFacet) !== "live") return;
    const target = eventTargetElement(event);
    if (!target || !this.view.scrollDOM.contains(target)) return;
    if (isInteractiveTarget(this.view, target)) return;
    if (isBesideSourcePreview(target)) return;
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
    };
    // Defer the press until we know whether it becomes a marquee drag. A
    // sub-threshold release routes its click intent directly on mouseup
    // instead of replaying a synthetic mousedown after the button is up.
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
    if (this.suppressNextMouseUp) {
      this.suppressNextMouseUp = false;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      return;
    }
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
    if (!this.view.contentDOM.contains(origin.target)) {
      this.handleMarginClick(origin, event.shiftKey);
      return;
    }
    this.placeCaret(origin, event.shiftKey);
  };

  private readonly onPointerUp = (): void => {
    if (!this.origin) return;
    this.autoScroller.stop();
    if (this.active) {
      this.suppressNextMouseUp = true;
      this.endDrag();
    }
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
    // ADR-061: freeze syntax reveal for the whole drag, independently of
    // whether the pointer-hold extension mounted before or after this one.
    beginPointerHold(this.view);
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
      (this.view.dom.ownerDocument.defaultView ?? window)
        .getSelection()
        ?.removeAllRanges();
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

  private handleMarginClick(origin: PendingOrigin, shiftKey: boolean): void {
    if (origin.target.closest(".cm-scroller-title")) return;
    const scroller = this.view.scrollDOM;
    const metrics = scrollMetrics(scroller);
    if (
      (scroller.clientWidth > 0 && origin.x >= metrics.left + scroller.clientWidth) ||
      (scroller.clientHeight > 0 && origin.y >= metrics.top + scroller.clientHeight)
    ) {
      return;
    }
    const pos = marginClickPos(this.view, origin.x, origin.y);
    if (pos === null) return;
    this.view.focus();
    const state = this.view.state;
    const main = state.selection.main;
    const anchor = shiftKey ? main.anchor : pos;
    if (
      state.selection.ranges.length === 1 &&
      main.anchor === anchor &&
      main.head === pos
    ) {
      return;
    }
    this.view.dispatch({
      selection: { anchor, head: pos },
      userEvent: "select.pointer",
    });
  }

  /**
   * Place the caret for a sub-threshold press on a non-text surface inside
   * the content column. This replaces the old synthetic mousedown replay:
   * the click intent is applied directly, with shift extending the existing
   * selection exactly like CodeMirror's own mousedown handler.
   */
  private placeCaret(origin: PendingOrigin, shiftKey: boolean): void {
    if (!origin.target.isConnected) return;
    // A selectable widget under an active selection owns the press: its
    // `click` handler decides between selecting and activating (media opens
    // the viewer on the second click), so the selection survives until
    // `click` runs.
    if (!shiftKey && selectedWidgetOwnsClick(this.view, origin.target)) return;
    this.view.focus();
    let pos: number | null = null;
    try {
      pos = this.view.posAtCoords({ x: origin.x, y: origin.y });
    } catch {
      pos = null;
    }
    if (pos === null) {
      pos = marginClickPos(this.view, origin.x, origin.y);
    }
    if (pos === null) return;
    const state = this.view.state;
    const main = state.selection.main;
    const anchor = shiftKey ? main.anchor : pos;
    if (
      state.selection.ranges.length === 1 &&
      main.anchor === anchor &&
      main.head === pos
    ) {
      return;
    }
    this.view.dispatch({
      selection: { anchor, head: pos },
      userEvent: "select.pointer",
    });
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

  private endDrag(deferHoldRelease = false): void {
    this.autoScroller.stop();
    this.origin = null;
    this.active = false;
    this.pointer = null;
    this.resetDocumentTracking();
    this.view.scrollDOM.classList.remove(MARQUEE_ACTIVE_CLASS);
    this.box?.remove();
    this.box = null;
    if (deferHoldRelease) {
      this.releasePointerHoldLater();
    } else {
      endPointerHold(this.view);
    }
  }

  /** Release the pointer-hold gate from a microtask. `endPointerHold`
   *  dispatches, and CodeMirror rejects dispatches made synchronously from
   *  inside `PluginValue.update()` (or a destroy during teardown), which would
   *  leave `pointerHoldField` stuck `true`. */
  private releasePointerHoldLater(): void {
    const view = this.view;
    queueMicrotask(() => {
      // A view destroyed before the microtask is not dispatched into.
      if (!view.dom.isConnected) return;
      endPointerHold(view);
    });
  }

  update(update: ViewUpdate): void {
    if (
      this.origin &&
      update.state.facet(renderModeFacet) !== "live"
    ) {
      this.endDrag(true);
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.suppressNextMouseUp = false;
    this.autoScroller.destroy();
    this.endDrag(true);
    this.disposables.dispose();
  }
}

const marqueeSelectionPlugin = ViewPlugin.fromClass(MarqueeSelectionPlugin);

export const marqueeSelectionExtension: Extension = [
  MARQUEE_THEME,
  marqueeSelectionPlugin,
];
