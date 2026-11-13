import { EditorState } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { enclosingCallout, type CalloutInfo } from "./callouts";
import {
  clearCalloutRaw,
  isCalloutRaw,
  setCalloutRaw,
} from "./callout-raw";

/**
 * Hover chrome for a line-decorated callout: one ring around the whole card
 * plus the `</>` source chip. The ring is an overlay, not line decorations —
 * a run of lines has no wrapper element CM can decorate, and per-line borders
 * would draw lines between rows.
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

class CalloutChrome {
  private ring: HTMLElement | null = null;
  private hovered: CalloutInfo | null = null;
  private readonly onScroll = () => this.position();

  constructor(private readonly view: EditorView) {
    view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
  }

  update(update: ViewUpdate): void {
    if (!this.hovered) return;
    if (update.docChanged || update.viewportChanged || update.geometryChanged) {
      const info = enclosingCallout(update.state, this.hovered.from);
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
    // Reading mode / export has no source to edit: no chip, no ring.
    if (
      this.view.state.facet(EditorState.readOnly) ||
      !this.view.state.facet(EditorView.editable)
    ) {
      this.clear();
      return;
    }

    const target = event.target as HTMLElement | null;
    // Keep the ring while the pointer is on the chip itself.
    if (target?.closest(`.${CALLOUT_RING_CLASS}`)) return;

    const host = target?.closest<HTMLElement>(
      ".cm-line.cm-callout, .cm-callout-widget",
    );
    if (!host) {
      this.clear();
      return;
    }

    const coords = { x: event.clientX, y: event.clientY };
    const pos =
      host.classList.contains("cm-callout-widget")
        ? (this.view.posAtCoords(coords) ?? this.view.posAtDOM(host))
        : this.view.posAtDOM(host);
    const info = enclosingCallout(this.view.state, pos);
    if (!info) {
      this.clear();
      return;
    }
    if (
      this.hovered &&
      this.hovered.from === info.from &&
      this.hovered.to === info.to
    ) {
      return;
    }
    this.hovered = info;
    this.render();
  }

  handleMouseLeave(): void {
    this.clear();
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
        const raw = isCalloutRaw(this.view.state, current.from);
        this.view.dispatch({
          effects: raw
            ? clearCalloutRaw.of(current)
            : setCalloutRaw.of(current),
        });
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

    const startLine = lineElementAt(this.view, info.from);
    if (!startLine) return;
    // A folded callout's body lines are replaced; fall back to the header row.
    const endLine = lineElementAt(this.view, Math.max(info.from, info.to - 1));

    const start = startLine.getBoundingClientRect();
    const end = endLine?.getBoundingClientRect() ?? start;
    const editor = this.view.dom.getBoundingClientRect();

    this.ring.style.left = `${start.left - editor.left}px`;
    this.ring.style.top = `${start.top - editor.top}px`;
    this.ring.style.width = `${end.right - start.left}px`;
    this.ring.style.height = `${end.bottom - start.top}px`;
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
  },
});
