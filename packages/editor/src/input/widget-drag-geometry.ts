/**
 * Shared DOM & syntax geometry helpers for Live Preview widget-drag and
 * marquee selection (ADR-0142).
 *
 * Keeps span parsing, frontmatter exclusion, text-line hit testing, atomic
 * callout/fenced-code expansion, and scroll-space coordinate conversion in one
 * place so `hybrid-widget-drag.ts` and `marquee-selection.ts` stay aligned.
 */
import type { EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import type { EditorView } from "@codemirror/view";
import { outermostCallout } from "../preview/callouts";
import { livePreviewField } from "../preview/live-preview";
import { isBasaltFencedBlockNode } from "../syntax/fenced-blocks";

export const WIDGET_SPAN_FROM_ATTR = "data-widget-from";
export const WIDGET_SPAN_TO_ATTR = "data-widget-to";
export const WIDGET_SELECTOR = `[${WIDGET_SPAN_FROM_ATTR}][${WIDGET_SPAN_TO_ATTR}]`;
export const BLOCK_FRAME_CLASS = "cm-block-frame";

export interface Span {
  from: number;
  to: number;
}

export interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface BodyBlock extends Rect, Span {}

export interface ScrollMetrics {
  left: number;
  top: number;
  right: number;
  bottom: number;
  scrollLeft: number;
  scrollTop: number;
}

export function eventTargetElement(event: Event): Element | null {
  const target = event.target;
  if (typeof Element !== "undefined" && target instanceof Element)
    return target;
  if (typeof Node !== "undefined" && target instanceof Node)
    return target.parentElement;
  return null;
}

export function elementRect(el: Element): Rect | null {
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

export function hasVerticalSize(rect: Rect): boolean {
  return rect.bottom > rect.top;
}

export function scrollMetrics(scroll: HTMLElement): ScrollMetrics {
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
export function toScrollSpace(rect: Rect, metrics: ScrollMetrics): Rect {
  return {
    left: rect.left - metrics.left + metrics.scrollLeft,
    right: rect.right - metrics.left + metrics.scrollLeft,
    top: rect.top - metrics.top + metrics.scrollTop,
    bottom: rect.bottom - metrics.top + metrics.scrollTop,
  };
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

function fencedSpan(
  state: EditorState,
  positions: readonly number[],
): Span | null {
  const length = state.doc.length;
  const tree = syntaxTree(state);
  for (const raw of positions) {
    const pos = Math.max(0, Math.min(length, raw));
    let node: SyntaxNode | null = tree.resolveInner(pos, 1);
    if (!node) node = tree.resolveInner(pos, -1);
    for (
      let current: SyntaxNode | null = node;
      current;
      current = current.parent
    ) {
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

export function expandAtomicSpan(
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

export function collectBodyBlocks(view: EditorView): BodyBlock[] {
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

export function contentColumn(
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

/**
 * Resolve the caret position for a plain click in the outer scroller margins
 * (outside `.cm-content`): line/block start on the left, end on the right,
 * document end below the last rendered block, or `main.from` when no block
 * layout is available and a non-empty selection is active.
 */
export function marginClickPos(
  view: EditorView,
  clientX: number,
  clientY: number,
): number | null {
  const metrics = scrollMetrics(view.scrollDOM);
  const scrollX = clientX - metrics.left + metrics.scrollLeft;
  const scrollY = clientY - metrics.top + metrics.scrollTop;
  const blocks = collectBodyBlocks(view).map((block) => ({
    ...block,
    ...toScrollSpace(block, metrics),
  }));
  const column = contentColumn(view, blocks, metrics);
  const side: "left" | "right" | "center" = !column
    ? "center"
    : scrollX < column.left
      ? "left"
      : scrollX > column.right
        ? "right"
        : "center";

  if (blocks.length === 0) {
    const main = view.state.selection.main;
    return main.empty ? null : main.from;
  }

  let minTop = Number.POSITIVE_INFINITY;
  let maxBottom = Number.NEGATIVE_INFINITY;
  let firstBlock = blocks[0];
  let hit: BodyBlock | null = null;
  let nearest = blocks[0];
  let nearestDist = Number.POSITIVE_INFINITY;

  for (const block of blocks) {
    if (block.top < minTop) {
      minTop = block.top;
      firstBlock = block;
    }
    if (block.bottom > maxBottom) maxBottom = block.bottom;

    if (scrollY >= block.top && scrollY <= block.bottom) {
      if (!hit || block.to - block.from < hit.to - hit.from) hit = block;
    }
    const dist =
      scrollY < block.top
        ? block.top - scrollY
        : scrollY > block.bottom
          ? scrollY - block.bottom
          : 0;
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = block;
    }
  }

  if (hit) {
    if (side === "left") return hit.from;
    if (side === "right") return hit.to;
    const main = view.state.selection.main;
    return main.empty ? hit.from : main.from;
  }
  if (scrollY > maxBottom) return view.state.doc.length;
  if (scrollY < minTop) return firstBlock.from;
  return side === "right" ? nearest.to : nearest.from;
}
