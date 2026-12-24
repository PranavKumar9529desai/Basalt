/**
 * Card for an `.html` widget asset (`![[widget.html|Title]]`).
 *
 * Deliberately not a media element and not an iframe: the note holds a
 * one-row, native-DOM card (no React inside widgets — the keystroke path stays
 * React-free) styled with `--sat-*` tokens. Its single action hands the target
 * to the existing open-file path, where the asset leaf mounts the sandboxed
 * frame. Pasting a document does not run it; only this explicit action does.
 */
import { EditorView, WidgetType } from "@codemirror/view";
import { basename } from "@workspace/utils/pure";
import { openLinkFacet } from "../facets";
import { extensionOf, type EmbedDimensions } from "../input/embed-utils";
import {
  setWidgetSpan,
  syncWidgetSelection,
} from "../input/widget-selection-overlay";
import { rebuildStats } from "../perf/rebuild-stats";

/** Card that stands in for an `.html` widget asset in the note. */
export const HTML_CARD_CLASS = "cm-embed-html-card";

/**
 * True for a widget asset. `.html` is the one format the note renders as a
 * card and the leaf renders only through `widget://`: `resolveAsset` refuses
 * it, so every call site branches here before asking for a URL.
 */
export function isHtmlWidgetTarget(target: string): boolean {
  return extensionOf(target) === "html";
}

/**
 * The widget card is one row: no iframe, no media element, a constant box for
 * CM6's height map. Same token set the rest of the app styles with.
 */
export const HTML_CARD_THEME = EditorView.baseTheme({
  [`.${HTML_CARD_CLASS}`]: {
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    verticalAlign: "middle",
    maxWidth: "100%",
    padding: "3px 8px",
    border: "1px solid var(--sat-layout-border)",
    borderRadius: "var(--sat-radius-md, 8px)",
    backgroundColor: "var(--sat-surface-2)",
    color: "var(--sat-text-primary)",
    fontSize: "0.85em",
    lineHeight: "1.4",
    boxSizing: "border-box",
    cursor: "text",
  },
  [`.${HTML_CARD_CLASS} .cm-embed-html-kind`]: {
    flexShrink: "0",
    padding: "0 5px",
    borderRadius: "4px",
    backgroundColor: "var(--sat-surface-3)",
    color: "var(--sat-text-muted)",
    fontFamily: "var(--sat-font-mono, ui-monospace, monospace)",
    fontSize: "0.85em",
    letterSpacing: "0.04em",
    textTransform: "uppercase",
  },
  [`.${HTML_CARD_CLASS} .cm-embed-html-title`]: {
    minWidth: "0",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  [`.${HTML_CARD_CLASS} .cm-embed-html-size`]: {
    flexShrink: "0",
    color: "var(--sat-text-muted)",
    fontVariantNumeric: "tabular-nums",
  },
  [`.${HTML_CARD_CLASS} .cm-embed-html-action`]: {
    flexShrink: "0",
    padding: "1px 8px",
    border: "1px solid var(--sat-layout-border)",
    borderRadius: "4px",
    background: "transparent",
    color: "var(--sat-accent-primary, #3b82f6)",
    font: "inherit",
    cursor: "pointer",
  },
  [`.${HTML_CARD_CLASS} .cm-embed-html-action:hover`]: {
    backgroundColor: "var(--sat-surface-3)",
    borderColor: "var(--sat-accent-primary, #3b82f6)",
  },
});

export class EmbedHtmlCardWidget extends WidgetType {
  constructor(
    private readonly target: string,
    public from?: number,
    public to?: number,
    private readonly isLive: boolean = true,
    private readonly dimensions?: EmbedDimensions,
  ) {
    super();
  }

  private get spanLength(): number | undefined {
    return this.from !== undefined && this.to !== undefined
      ? this.to - this.from
      : undefined;
  }

  eq(other: EmbedHtmlCardWidget): boolean {
    if (
      this.target !== other.target ||
      this.isLive !== other.isLive ||
      this.spanLength !== other.spanLength ||
      this.dimensions?.width !== other.dimensions?.width ||
      this.dimensions?.height !== other.dimensions?.height ||
      this.dimensions?.alt !== other.dimensions?.alt
    ) {
      return false;
    }
    this.from = other.from;
    this.to = other.to;
    return true;
  }

  updateDOM(dom: HTMLElement): boolean {
    if (!dom.classList.contains(HTML_CARD_CLASS)) return false;
    if (dom.dataset.embedTarget !== this.target) return false;
    setWidgetSpan(dom, this.from, this.to);
    return true;
  }

  /** One row, constant height: CM6's height map does not re-measure the card. */
  get estimatedHeight(): number {
    return 30;
  }

  toDOM(view: EditorView): HTMLElement {
    rebuildStats.toDom += 1;

    const title = this.dimensions?.alt || basename(this.target) || this.target;
    const card = document.createElement("div");
    card.className = HTML_CARD_CLASS;
    card.dataset.embedTarget = this.target;
    setWidgetSpan(card, this.from, this.to);
    syncWidgetSelection(card, view.state, this.from, this.to);
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", `HTML widget: ${title}`);

    const kind = document.createElement("span");
    kind.className = "cm-embed-html-kind";
    kind.textContent = "HTML";

    const label = document.createElement("span");
    label.className = "cm-embed-html-title";
    label.textContent = title;
    label.title = this.target;

    const size = document.createElement("span");
    size.className = "cm-embed-html-size";
    size.textContent = this.dimensions?.width
      ? this.dimensions.height
        ? `${this.dimensions.width} × ${this.dimensions.height}`
        : `${this.dimensions.width}px`
      : "";
    size.hidden = !size.textContent;

    const action = document.createElement("button");
    action.type = "button";
    action.className = "cm-embed-html-action";
    action.textContent = "Open";
    action.title = "Open in the sandboxed widget view";
    action.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      // Existing open-file path: the asset leaf routes `.html` to the widget
      // view. The leaf mints its `widget://` URL; this card only opens the path.
      view.state.facet(openLinkFacet)?.(this.target);
    });

    if (this.isLive) {
      card.addEventListener("click", (event) => {
        if (
          (event.target as HTMLElement | null)?.closest(".cm-embed-html-action")
        ) {
          return;
        }
        // Cursor-aware reveal: parking the caret inside the embed span lets
        // live preview paint the raw `![[…]]` source, same as the html-block
        // widget. Reading mode has no raw state, so it stays click-inert.
        if (this.from === undefined) return;
        view.dispatch({ selection: { anchor: this.from } });
        view.focus();
      });
    }

    card.append(kind, label, size, action);
    return card;
  }

  ignoreEvent(): boolean {
    return true;
  }
}
