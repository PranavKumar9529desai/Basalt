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
import { EditorSelection, type Extension } from "@codemirror/state";
import {
  EditorView,
  ViewPlugin,
  type PluginValue,
  type ViewUpdate,
} from "@codemirror/view";
import { DisposableStore } from "@workspace/utils";
import { renderModeFacet } from "../preview/render-mode";
import { pointerHoldField, setPointerHold } from "../preview/pointer-hold";
import {
  MARQUEE_ACTIVE_CLASS,
  MARQUEE_BOX_CLASS,
  MARQUEE_THEME,
} from "./marquee-theme";
import { MarqueeAutoScroller } from "./marquee-autoscroll";
import {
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
  detail: number;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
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

class MarqueeSelectionPlugin implements PluginValue {
  private origin: PendingOrigin | null = null;
  private active = false;
  private replaying = false;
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
      this.handleMarginClick(origin);
      return;
    }
    this.replayMouseDown(origin);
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

  private handleMarginClick(origin: PendingOrigin): void {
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
    if (state.selection.ranges.length === 1 && main.empty && main.head === pos) {
      return;
    }
    this.view.dispatch({
      selection: EditorSelection.cursor(pos),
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
      // This mousedown was replayed inside mouseup, so no matching mouseup
      // will follow if PointerHoldTracker's capture listener already ran.
      if (this.view.state.field(pointerHoldField, false)) {
        this.view.dispatch({ effects: setPointerHold.of(false) });
      }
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
    this.suppressNextMouseUp = false;
    this.autoScroller.destroy();
    this.endDrag();
    this.disposables.dispose();
  }
}

const marqueeSelectionPlugin = ViewPlugin.fromClass(MarqueeSelectionPlugin);

export const marqueeSelectionExtension: Extension = [
  MARQUEE_THEME,
  marqueeSelectionPlugin,
];
