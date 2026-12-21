import { EditorState } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { createIconSvg } from "@workspace/ui/components/icons";
import { outermostCallout, type CalloutInfo } from "./callouts";
import {
  clearCalloutRaw,
  isCalloutRaw,
  rawCalloutAt,
  setCalloutRaw,
} from "./callout-raw";
import { renderModeFacet } from "./render-mode";

/**
 * Hover chrome for a line-decorated callout: one ring around the whole card
 * plus the `</>` source chip. The ring is an overlay, not line decorations —
 * a run of lines has no wrapper element CM can decorate, and per-line borders
 * would draw lines between rows.
 *
 * Ownership is split. The ring follows the outermost callout — one boundary
 * per rendered container, so nested callouts do not draw rings inside rings.
 * The chip follows the edit unit: a nested widget keeps its own source chip
 * (the caret cannot enter an `events: "own"` widget, so its chip is the only
 * door to its source), and the callout chip appears only while the pointer is
 * on the callout's own lines, where it reveals the container raw. Plain
 * containers (blockquote/list) have no chrome, so a widget there keeps its
 * chip too.
 */
export const CALLOUT_RING_CLASS = "cm-callout-hover-ring";
export const CALLOUT_SOURCE_CLASS = "cm-callout-source";
/** Set on `.cm-content` while the callout chip is up; widget chips hide under
 *  it so two source controls can never be visible at once. */
export const CALLOUT_CHIP_ACTIVE_CLASS = "cm-callout-chip-active";

/** The rendered row a position lives in: a text line, or the shell wrapping a
 *  block widget (which replaces its lines, so no `.cm-line` exists there). */
function rowElementAt(view: EditorView, pos: number): HTMLElement | null {
  try {
    const dom = view.domAtPos(pos);
    const node =
      dom.node.nodeType === Node.TEXT_NODE
        ? dom.node.parentElement
        : (dom.node as HTMLElement);
    const row = node?.closest<HTMLElement>(".cm-line, .cm-block-shell");
    if (row) return row;
  } catch {
    // Fall through: a widget's replaced position resolves to the content
    // element, which has no row ancestor.
  }
  // Pick the rendered row whose start is the last one at or before `pos`.
  const content = view.contentDOM as HTMLElement | undefined;
  if (!content) return null;
  let best: HTMLElement | null = null;
  let bestStart = -1;
  for (const child of content.children) {
    if (!(child instanceof HTMLElement)) continue;
    if (!child.matches(".cm-line, .cm-block-shell")) continue;
    try {
      const start = view.posAtDOM(child);
      if (start <= pos && start > bestStart) {
        best = child;
        bestStart = start;
      }
    } catch {
      // Detached row: a later one may still cover the position.
    }
  }
  return best;
}

/** Does the event's own path include an element with this class? Reads the
 *  spec path, so widget DOM (SVG, shadow roots) and retargeting cannot make
 *  the hit test miss. */
function pathHasClass(event: Event, className: string): boolean {
  return event
    .composedPath()
    .some((node) => node instanceof Element && node.classList.contains(className));
}

/** Document line a rendered `.cm-line` element stands for. */
function lineAtElement(
  view: EditorView,
  element: HTMLElement,
): { from: number; to: number } {
  const doc = view.state.doc;
  const line = doc.lineAt(view.posAtDOM(element));
  return { from: line.from, to: line.to };
}

export interface CalloutRingBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Ring geometry in `view.dom` coordinates, clamped to the rendered viewport:
 * a tall callout's header can sit above the visible range, so the ring starts
 * at the first line CM still renders (or at the hovered line when that line
 * has no DOM) and ends at the last. Without the clamp, hovering a visible
 * line deep inside a tall callout would measure a header row that is not on
 * screen and lose the chip.
 */
export function calloutRingBox(
  view: EditorView,
  info: CalloutInfo,
  hoverPos: number,
): CalloutRingBox | null {
  const viewport = view.viewport;
  if (info.to < viewport.from || info.from > viewport.to) return null;
  const startPos = Math.max(info.from, viewport.from);
  const endPos = Math.min(Math.max(info.from, info.to - 1), viewport.to);

  const startRow =
    rowElementAt(view, startPos) ?? rowElementAt(view, hoverPos);
  if (!startRow) return null;
  // The closing row can be a block widget (math, mermaid, query …), which
  // replaces its lines: a line-only lookup would end the ring at the header.
  const endRow = endPos > startPos ? rowElementAt(view, endPos) : null;

  const start = startRow.getBoundingClientRect();
  const end = endRow?.getBoundingClientRect() ?? start;
  const editor = view.dom.getBoundingClientRect();
  const top = Math.max(start.top, editor.top);
  const bottom = Math.min(end.bottom, editor.bottom);
  return {
    left: start.left - editor.left,
    top: top - editor.top,
    width: Math.max(end.right - start.left, 0),
    height: Math.max(bottom - top, 0),
  };
}

class CalloutChrome {
  private ring: HTMLElement | null = null;
  private chip: HTMLElement | null = null;
  /** A widget owns the chip for its own area; the callout chip is only for
   *  the callout's own lines. */
  private showChip = true;
  private hovered: CalloutInfo | null = null;
  private hoverPos = 0;
  private readonly onScroll = () => this.position();

  constructor(private readonly view: EditorView) {
    view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
  }

  /** Source editing needs a live, editable surface: reading mode and export
   * have no source to reveal and no chip to offer. */
  private interactive(): boolean {
    const state = this.view.state;
    return (
      state.facet(renderModeFacet) === "live" &&
      !state.facet(EditorState.readOnly) &&
      state.facet(EditorView.editable)
    );
  }

  update(update: ViewUpdate): void {
    if (!this.interactive()) {
      this.clear();
      return;
    }
    if (!this.hovered) return;
    if (update.docChanged || update.viewportChanged || update.geometryChanged) {
      // Positions are pre-edit: map the hover anchor through this update's
      // changes so an edit above the callout does not move the ring to a
      // neighbouring card (or off the document).
      const anchor = update.docChanged
        ? update.changes.mapPos(this.hovered.from, -1)
        : this.hovered.from;
      const info = outermostCallout(update.state, anchor);
      if (!info) {
        this.clear();
        return;
      }
      this.hovered = info;
      if (update.docChanged) {
        this.hoverPos = update.changes.mapPos(this.hoverPos, -1);
      }
      this.position();
    }
  }

  destroy(): void {
    this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
    this.clear();
  }

  handleMouseMove(event: MouseEvent): void {
    if (!this.interactive()) {
      this.clear();
      return;
    }

    const target = event.target as HTMLElement | null;
    // Keep the ring while the pointer is on the chip itself.
    if (pathHasClass(event, CALLOUT_RING_CLASS)) return;

    // Lines and nested widget roots both belong to the outermost callout: the
    // ring marks the container either way. The chip follows the edit unit, so
    // a widget area keeps its own and the callout chip is only for its lines.
    const overWidget = pathHasClass(event, "cm-block-shell");
    const lineHost = overWidget
      ? null
      : target?.closest<HTMLElement>(".cm-line.cm-callout");
    let pos: number;
    let hoverPos: number;
    if (lineHost) {
      const line = lineAtElement(this.view, lineHost);
      pos = Math.max(line.from, line.to - 1);
      hoverPos = line.from;
    } else {
      const widget = target?.closest<HTMLElement>(".cm-block-shell");
      if (!widget) {
        this.clear();
        return;
      }
      pos = this.posForWidget(widget, event);
      hoverPos = pos;
    }

    const info = outermostCallout(this.view.state, pos);
    if (!info) {
      this.clear();
      return;
    }
    if (
      this.hovered &&
      this.hovered.from === info.from &&
      this.hovered.to === info.to &&
      this.showChip === (lineHost !== null)
    ) {
      this.hoverPos = hoverPos;
      this.position();
      return;
    }
    this.hovered = info;
    this.hoverPos = hoverPos;
    this.showChip = lineHost !== null;
    this.syncChipState();
    this.render();
  }

  private posForWidget(widget: HTMLElement, event: MouseEvent): number {
    try {
      return this.view.posAtDOM(widget);
    } catch {
      return (
        this.view.posAtCoords({ x: event.clientX, y: event.clientY }) ??
        this.hoverPos
      );
    }
  }

  handleMouseLeave(): void {
    this.clear();
  }

  /** Escape closes raw source, and only when the caret is inside a raw
   *  callout — every other Escape keeps its normal meaning. */
  handleEscape(event: KeyboardEvent): boolean {
    if (event.key !== "Escape") return false;
    // A completion popup owns Escape while it is open; clearing source under
    // it would swallow the user's first Escape.
    if (document.querySelector(".cm-tooltip-autocomplete")) return false;
    const state = this.view.state;
    const raw = rawCalloutAt(state, state.selection.main.head);
    if (!raw) return false;
    event.preventDefault();
    // Exit source mode to a rendered card: the caret was possibly on the
    // header line (raw toggle parks it there), which would keep the header
    // raw via title-edit reveal. Step past the callout instead.
    const end = Math.min(raw.to + 1, state.doc.length);
    this.view.dispatch({
      effects: clearCalloutRaw.of(raw),
      selection: { anchor: end },
    });
    return true;
  }

  private clear(): void {
    this.hovered = null;
    this.chip = null;
    this.ring?.remove();
    this.ring = null;
    this.syncChipState();
  }

  /** One chip per edit unit: while the callout chip is up, the widget chips
   *  inside it stay hidden, so a focused widget cannot light a second one. */
  private syncChipState(): void {
    this.view.contentDOM.classList.toggle(
      CALLOUT_CHIP_ACTIVE_CLASS,
      this.showChip && this.hovered !== null,
    );
  }

  private render(): void {
    const info = this.hovered;
    if (!info) return;

    if (!this.ring) {
      this.ring = document.createElement("div");
      this.ring.className = CALLOUT_RING_CLASS;
      this.view.dom.appendChild(this.ring);
    }
    if (this.showChip && !this.chip) {
      this.chip = this.createChip();
      this.ring.appendChild(this.chip);
    } else if (!this.showChip && this.chip) {
      this.chip.remove();
      this.chip = null;
    }
    this.position();
  }

  private createChip(): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `cm-code-btn-toggle ${CALLOUT_SOURCE_CLASS}`;
    const title = "Edit as raw Markdown";
    button.title = title;
    button.setAttribute("aria-label", title);
    button.replaceChildren(
      createIconSvg("code-2", { size: 14, stroke: 2 }) ??
        document.createDocumentFragment(),
    );
    button.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const current = this.hovered;
      if (!current) return;
      if (isCalloutRaw(this.view.state, current.from)) {
        // Leaving source mode should render the header again. The caret was
        // parked at the header end when raw turned on, and a caret on that
        // line keeps the header raw (title editing reveal); step just past
        // the callout so the whole card renders.
        const end = Math.min(current.to + 1, this.view.state.doc.length);
        this.view.dispatch({
          effects: clearCalloutRaw.of(current),
          selection: { anchor: end },
        });
      } else {
        // Enter the callout as part of the toggle: raw mode closes as soon
        // as the selection sits outside the owner, so a chip click that left
        // the caret behind would immediately undo itself. The end of the
        // header line is inside the title, so typing keeps the callout.
        const headerEnd = this.view.state.doc.lineAt(current.from).to;
        this.view.dispatch({
          effects: setCalloutRaw.of(current),
          selection: { anchor: headerEnd },
        });
      }
      this.view.focus();
    });
    return button;
  }

  private position(): void {
    const info = this.hovered;
    if (!info || !this.ring) return;
    const box = calloutRingBox(this.view, info, this.hoverPos);
    if (!box) {
      this.clear();
      return;
    }
    this.ring.style.left = `${box.left}px`;
    this.ring.style.top = `${box.top}px`;
    this.ring.style.width = `${box.width}px`;
    this.ring.style.height = `${box.height}px`;
  }
}

export const calloutChromePlugin = ViewPlugin.fromClass(CalloutChrome, {
  eventHandlers: {
    mousemove(event) {
      this.handleMouseMove(event);
      return false;
    },
    mouseleave() {
      this.handleMouseLeave();
      return false;
    },
    keydown(event) {
      return this.handleEscape(event);
    },
  },
});
