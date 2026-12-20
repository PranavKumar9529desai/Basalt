/**
 * Universal widget selection overlay (ADR-0142).
 *
 * A block or inline widget whose raw Markdown span is covered by a non-empty
 * CodeMirror selection paints the same translucent `--sat-*` tint and subtle
 * border ring. The selection stays CodeMirror's raw `[from, to]` range, so
 * delete/copy/cut/typing/undo work uniformly across mixed text and widgets
 * without a parallel selection model. Native primary text `::selection` is
 * untouched (no `drawSelection()`).
 *
 * Widgets stamp their raw span on the DOM element (`data-widget-from` /
 * `data-widget-to`); this plugin resolves the current start through
 * `view.posAtDOM` so a mapped widget stays accurate after edits above it.
 */
import { Facet, type EditorState } from "@codemirror/state";
import {
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { renderModeFacet } from "../preview/render-mode";

/** Present only when the live editor stack registered the overlay extension. */
export const widgetSelectionOverlayFacet = Facet.define<boolean, boolean>({
  combine: (values) => values.includes(true),
});

/** Class on a widget DOM root while a non-empty selection covers its span. */
export const WIDGET_SELECTION_CLASS = "cm-widget-selected";
/** Semantic alias for the same selected state (unified with embed styling). */
export const WIDGET_SELECTION_OVERLAY_CLASS = "cm-widget-selection-overlay";
export const WIDGET_SELECTION_LEGACY_CLASS = "is-widget-selected";

const SPAN_FROM_ATTR = "data-widget-from";
const SPAN_TO_ATTR = "data-widget-to";

/** Stamp the raw Markdown span onto a widget root for the overlay plugin. */
export function setWidgetSpan(
  el: HTMLElement,
  from: number | undefined,
  to: number | undefined,
): void {
  if (
    from === undefined ||
    to === undefined ||
    !Number.isFinite(from) ||
    !Number.isFinite(to) ||
    from >= to
  ) {
    delete el.dataset.widgetFrom;
    delete el.dataset.widgetTo;
    return;
  }
  el.dataset.widgetFrom = String(from);
  el.dataset.widgetTo = String(to);
}

/** True when any non-empty selection range intersects `[from, to]`. */
export function nonEmptySelectionOverlaps(
  state: EditorState,
  from: number,
  to: number,
): boolean {
  for (const range of state.selection.ranges) {
    if (!range.empty && range.from < to && range.to > from) return true;
  }
  return false;
}

/** Collapsed-caret reveal predicates: non-empty selections keep widgets. */
export function blockRevealTouched(
  state: EditorState,
  from: number,
  to: number,
  reveal: "caret" | "inside",
): boolean {
  if (nonEmptySelectionOverlaps(state, from, to)) return false;
  for (const range of state.selection.ranges) {
    if (!range.empty) continue;
    if (reveal === "inside") {
      if (range.from > from && range.to < to) return true;
    } else if (range.from <= to && range.to >= from) {
      return true;
    }
  }
  return false;
}

export const WIDGET_SELECTION_OVERLAY_THEME = EditorView.baseTheme({
  [`.${WIDGET_SELECTION_CLASS}`]: {
    position: "relative",
    borderRadius: "var(--sat-radius-sm)",
    outline: "1px solid var(--sat-editor-accent)",
    outlineOffset: "1px",
    userSelect: "none",
    WebkitUserSelect: "none",
  },
  [`.${WIDGET_SELECTION_CLASS}::after`]: {
    content: '""',
    position: "absolute",
    inset: "0",
    backgroundColor: "var(--sat-editor-selection)",
    borderRadius: "inherit",
    pointerEvents: "none",
    zIndex: "2",
  },
  [`.${WIDGET_SELECTION_CLASS} *`]: {
    userSelect: "none",
    WebkitUserSelect: "none",
  },
});

const WIDGET_SELECTION_CLASSES = [
  WIDGET_SELECTION_CLASS,
  WIDGET_SELECTION_OVERLAY_CLASS,
  WIDGET_SELECTION_LEGACY_CLASS,
] as const;

export function markWidgetSelected(el: HTMLElement): void {
  for (const cls of WIDGET_SELECTION_CLASSES) el.classList.add(cls);
  el.dataset.widgetSelected = "true";
}

export function clearWidgetSelected(el: HTMLElement): void {
  for (const cls of WIDGET_SELECTION_CLASSES) el.classList.remove(cls);
  delete el.dataset.widgetSelected;
}

/** Initial paint for a freshly mounted widget whose span is already selected. */
export function syncWidgetSelection(
  el: HTMLElement,
  state: EditorState,
  from: number | undefined,
  to: number | undefined,
): void {
  if (
    state.facet(widgetSelectionOverlayFacet) &&
    state.facet(renderModeFacet) === "live" &&
    from !== undefined &&
    to !== undefined &&
    nonEmptySelectionOverlaps(state, from, to)
  ) {
    markWidgetSelected(el);
  } else {
    clearWidgetSelected(el);
  }
}

class WidgetSelectionOverlay {
  private selected = new Set<HTMLElement>();
  private destroyed = false;
  private observer: MutationObserver | null = null;

  constructor(readonly view: EditorView) {
    overlays.set(view, this);
    // The DocView is created after plugins; sync once it has mounted.
    queueMicrotask(() => this.sync());
  }

  update(_update: ViewUpdate): void {
    // CM runs plugin updates before DocView DOM updates; the updateListener in
    // the extension syncs synchronously once the new DOM exists.
  }

  private watchDom(watch: boolean): void {
    if (!watch) {
      this.observer?.disconnect();
      this.observer = null;
      return;
    }
    if (this.observer || typeof MutationObserver === "undefined") return;
    this.observer = new MutationObserver(() => this.sync());
    this.observer.observe(this.view.contentDOM, {
      childList: true,
      subtree: true,
    });
  }

  sync(): void {
    if (this.destroyed) return;
    const live = this.view.state.facet(renderModeFacet) === "live";
    const ranges = live
      ? this.view.state.selection.ranges.filter((range) => !range.empty)
      : [];
    this.watchDom(ranges.length > 0);
    const next = new Set<HTMLElement>();
    if (ranges.length > 0) {
      const elements = this.view.contentDOM.querySelectorAll<HTMLElement>(
        `[${SPAN_FROM_ATTR}][${SPAN_TO_ATTR}]`,
      );
      for (const el of elements) {
        const metaFrom = Number(el.dataset.widgetFrom);
        const metaTo = Number(el.dataset.widgetTo);
        if (!Number.isFinite(metaFrom) || !Number.isFinite(metaTo)) continue;
        const length = metaTo - metaFrom;
        if (length <= 0) continue;
        let from = metaFrom;
        try {
          from = this.view.posAtDOM(el);
        } catch {
          continue;
        }
        if (!Number.isFinite(from)) from = metaFrom;
        const to = from + length;
        if (from !== metaFrom) {
          el.dataset.widgetFrom = String(from);
          el.dataset.widgetTo = String(to);
        }
        if (ranges.some((range) => range.from < to && range.to > from)) {
          next.add(el);
        }
      }
    }
    for (const el of this.selected) {
      if (!next.has(el)) this.clear(el);
    }
    for (const el of next) {
      if (!this.selected.has(el)) this.mark(el);
    }
    this.selected = next;
  }

  destroy(): void {
    this.destroyed = true;
    this.watchDom(false);
    for (const el of this.selected) this.clear(el);
    this.selected.clear();
    overlays.delete(this.view);
  }

  private mark(el: HTMLElement): void {
    markWidgetSelected(el);
  }

  private clear(el: HTMLElement): void {
    clearWidgetSelected(el);
  }
}

const overlays = new WeakMap<EditorView, WidgetSelectionOverlay>();

const overlayPlugin = ViewPlugin.fromClass(WidgetSelectionOverlay);

/** Live-mode extension: overlay theme + post-DOM-update sync + observer. */
export const widgetSelectionOverlayExtension = [
  widgetSelectionOverlayFacet.of(true),
  WIDGET_SELECTION_OVERLAY_THEME,
  overlayPlugin,
  EditorView.updateListener.of((update) => {
    if (
      update.docChanged ||
      update.selectionSet ||
      update.viewportChanged ||
      update.transactions.some((tr) => tr.effects.length > 0)
    ) {
      overlays.get(update.view)?.sync();
    }
  }),
];
