/**
 * Universal widget selection overlay (ADR-0142).
 *
 * A block or inline widget whose raw Markdown span is covered by a non-empty
 * CodeMirror selection paints the same translucent `--sat-*` tint without a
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

interface LiveSpan {
  from: number;
  to: number;
}

function validSpan(view: EditorView, from: number, to: number): LiveSpan | null {
  const length = view.state.doc.length;
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  if (from < 0 || to > length || from >= to) return null;
  return { from, to };
}

function attributeSpan(view: EditorView, el: HTMLElement): LiveSpan | null {
  return validSpan(
    view,
    Number(el.dataset.widgetFrom),
    Number(el.dataset.widgetTo),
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

interface WidgetDecoration {
  from: number;
  to: number;
  widget: unknown;
}

/** First widget decoration starting at `pos` in the state-carried sets.
 *  Inline widgets are supplied by a ViewPlugin and are not in state; their
 *  spans are resolved from the DocView instead. */
function widgetDecorationAt(
  view: EditorView,
  pos: number,
): WidgetDecoration | null {
  let hit: WidgetDecoration | null = null;
  for (const value of view.state.facet(EditorView.decorations)) {
    let set;
    try {
      set = typeof value === "function" ? value(view) : value;
    } catch {
      continue;
    }
    set.between(pos, pos + 1, (from, to, decoration) => {
      if (hit || from !== pos) return;
      if (decoration.spec?.widget === undefined) return;
      hit = { from, to, widget: decoration.spec.widget };
      return false;
    });
    if (hit) break;
  }
  return hit;
}

function widgetFieldSpan(widget: unknown): LiveSpan | null {
  const candidate = widget as { from?: unknown; to?: unknown } | null;
  if (
    !candidate ||
    typeof candidate.from !== "number" ||
    typeof candidate.to !== "number"
  ) {
    return null;
  }
  return { from: candidate.from, to: candidate.to };
}

/** Position just past `el`, read from the DocView instead of the stamp. */
function domEnd(
  view: EditorView,
  el: HTMLElement,
  from: number,
): number | null {
  const parent = el.parentElement;
  if (!parent) return null;
  const index = Array.prototype.indexOf.call(parent.childNodes, el);
  if (index < 0) return null;
  try {
    const after = view.posAtDOM(parent, index + 1);
    if (!Number.isFinite(after) || after <= from) return null;
    // A block widget's tile carries the line break that follows it; the
    // decoration span stops before that break.
    if (
      !el.closest(".cm-line") &&
      view.state.doc.sliceString(after - 1, after) === "\n"
    ) {
      return after - 1 > from ? after - 1 : null;
    }
    return after;
  } catch {
    return null;
  }
}

/** Current document span of a widget root. The DOM stamp is only a fallback:
 *  mapped decorations move the DOM without rewriting the widget instance that
 *  produced it. */
function liveWidgetSpan(view: EditorView, el: HTMLElement): LiveSpan | null {
  const stamped = attributeSpan(view, el);
  const from = elementPos(view, el);
  if (from === null) return stamped;
  const decoration = widgetDecorationAt(view, from);
  if (decoration) {
    if (decoration.to > decoration.from) {
      return validSpan(view, decoration.from, decoration.to) ?? stamped;
    }
    // Point widget (beside-source preview): the kernel keeps the mounted
    // descriptor remapped, so the widget's own fields are the source span.
    const fieldSpan = widgetFieldSpan(decoration.widget);
    if (fieldSpan) return validSpan(view, fieldSpan.from, fieldSpan.to) ?? stamped;
    return stamped;
  }
  const end = domEnd(view, el, from);
  if (end !== null) return validSpan(view, from, end) ?? stamped;
  return stamped ? validSpan(view, from, from + (stamped.to - stamped.from)) : null;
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

export const WIDGET_SELECTION_OVERLAY_THEME = EditorView.baseTheme({
  [`.${WIDGET_SELECTION_CLASS}`]: {
    position: "relative",
    borderRadius: "var(--sat-radius-sm)",
    userSelect: "none",
    WebkitUserSelect: "none",
  },
  [`.${WIDGET_SELECTION_CLASS}::after`]: {
    content: '""',
    position: "absolute",
    inset: "0",
    backgroundColor: "var(--sat-editor-selection-blur)",
    borderRadius: "inherit",
    pointerEvents: "none",
    zIndex: "2",
  },
  [`&.cm-focused .${WIDGET_SELECTION_CLASS}::after`]: {
    backgroundColor: "var(--sat-editor-selection)",
  },
  [`.${WIDGET_SELECTION_CLASS} *`]: {
    userSelect: "none",
    WebkitUserSelect: "none",
  },
  // Keep table selection overlays tight around the rendered `<table>` box
  // (Obsidian parity) instead of painting across the full-width frame row.
  [`.cm-block-frame.${WIDGET_SELECTION_CLASS}:has(> .cm-table-block)::after`]: {
    display: "none",
  },
  [".cm-table-block table.cm-table-rendered"]: {
    position: "relative",
  },
  [`.cm-block-frame.${WIDGET_SELECTION_CLASS} > .cm-table-block table.cm-table-rendered::after`]:
    {
      content: '""',
      position: "absolute",
      inset: "0",
      backgroundColor: "var(--sat-editor-selection-blur)",
      borderRadius: "var(--sat-radius-sm)",
      pointerEvents: "none",
      zIndex: "2",
    },
  [`&.cm-focused .cm-block-frame.${WIDGET_SELECTION_CLASS} > .cm-table-block table.cm-table-rendered::after`]:
    {
      backgroundColor: "var(--sat-editor-selection)",
    },
});

export function markWidgetSelected(el: HTMLElement): void {
  el.classList.add(WIDGET_SELECTION_CLASS);
  el.dataset.widgetSelected = "true";
}

export function clearWidgetSelected(el: HTMLElement): void {
  el.classList.remove(WIDGET_SELECTION_CLASS);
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
        const span = liveWidgetSpan(this.view, el);
        if (!span) continue;
        if (el.dataset.widgetFrom !== String(span.from)) {
          el.dataset.widgetFrom = String(span.from);
        }
        if (el.dataset.widgetTo !== String(span.to)) {
          el.dataset.widgetTo = String(span.to);
        }
        if (
          ranges.some(
            (range) => range.from < span.to && range.to > span.from,
          )
        ) {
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
