import { EditorState } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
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
 * Ownership is outermost-first: the outermost callout owns the single source
 * chip for its whole subtree. Nested widgets still render and edit normally,
 * but their own chips are hidden inside a callout; hovering any part of the
 * subtree shows the outer callout chip, which reveals the entire container
 * raw. Plain containers (blockquote/list) have no chrome, so a widget there
 * keeps its own chip.
 */
export const CALLOUT_RING_CLASS = "cm-callout-hover-ring";
export const CALLOUT_SOURCE_CLASS = "cm-callout-source";

const SOURCE_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>`;

function lineElementAt(view: EditorView, pos: number): HTMLElement | null {
  try {
    const dom = view.domAtPos(pos);
    const node =
      dom.node.nodeType === Node.TEXT_NODE
        ? dom.node.parentElement
        : (dom.node as HTMLElement);
    return node?.closest<HTMLElement>(".cm-line") ?? null;
  } catch {
    return null;
  }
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

  const startLine =
    lineElementAt(view, startPos) ?? lineElementAt(view, hoverPos);
  if (!startLine) return null;
  // A folded callout's body lines are replaced; fall back to the header row.
  const endLine = endPos > startPos ? lineElementAt(view, endPos) : null;

  const start = startLine.getBoundingClientRect();
  const end = endLine?.getBoundingClientRect() ?? start;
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
      const info = outermostCallout(update.state, this.hovered.from);
      if (!info) {
        this.clear();
        return;
      }
      this.hovered = info;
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
    if (target?.closest(`.${CALLOUT_RING_CLASS}`)) return;

    // Lines and nested widget roots both belong to the outermost callout.
    const lineHost = target?.closest<HTMLElement>(".cm-line.cm-callout");
    let pos: number;
    let hoverPos: number;
    if (lineHost) {
      const line = lineAtElement(this.view, lineHost);
      pos = Math.max(line.from, line.to - 1);
      hoverPos = line.from;
    } else {
      const widget = target?.closest<HTMLElement>(".cm-callout-widget");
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
      this.hovered.to === info.to
    ) {
      this.hoverPos = hoverPos;
      return;
    }
    this.hovered = info;
    this.hoverPos = hoverPos;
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
    this.ring?.remove();
    this.ring = null;
  }

  private render(): void {
    const info = this.hovered;
    if (!info) return;

    if (!this.ring) {
      this.ring = document.createElement("div");
      this.ring.className = CALLOUT_RING_CLASS;

      const button = document.createElement("button");
      button.type = "button";
      button.className = `cm-code-btn-toggle ${CALLOUT_SOURCE_CLASS}`;
      const title = "Edit as raw Markdown";
      button.title = title;
      button.setAttribute("aria-label", title);
      button.innerHTML = SOURCE_ICON;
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
      this.ring.appendChild(button);
      this.view.dom.appendChild(this.ring);
    }
    this.position();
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
