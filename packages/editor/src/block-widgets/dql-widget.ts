import { Facet, type EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { BlockWidgetSpec } from "./registry";
import { renderModeFacet } from "../preview/render-mode";
import { createCodeToggleButton } from "./code-toggle-button";
import { escapeHtml, notifyEditorOfSizeChange } from "./utils";
import { renderDqlResult } from "./dql-html";
import { createBoundedCache } from "./cache";
export type {
  TypedValue,
  QueryColumn,
  QueryResult,
  RunQueryFn,
  OpenLinkFn,
} from "./dql-types";
import type { QueryResult, RunQueryFn, OpenLinkFn } from "./dql-types";
export { DQL_WIDGET_THEME } from "./dql-theme";

// ---------------------------------------------------------------------------
// Dependency facet — injected by the feature layer so this package stays pure
// (ADR-022 rule 2 / ADR-007: no Tauri, no IPC in packages/ui).
// ---------------------------------------------------------------------------

export const runQueryFacet = Facet.define<
  RunQueryFn | undefined,
  RunQueryFn | undefined
>({
  combine: (values) => values[0],
});

export const openLinkFacet = Facet.define<
  OpenLinkFn | undefined,
  OpenLinkFn | undefined
>({
  combine: (values) => values[0],
});

// ---------------------------------------------------------------------------
// Result cache — keyed by query text. Cleared when vault reindexes.
// Lives at module scope; each widget's toDOM checks before fetching.
// ---------------------------------------------------------------------------

const queryCache = createBoundedCache<QueryResult>(256);

export function clearQueryCache(): void {
  queryCache.clear();
}

/**
 * Live DQL widgets (mounted, viewport-visible) — refreshed in place by
 * `refreshDqlWidgets()` when vault data changes. Widgets register in toDOM
 * and unregister in destroy, so the set holds exactly the drawn instances.
 */
const liveDqlWidgets = new Set<DqlResultWidget>();

export function refreshDqlWidgets(): void {
  for (const widget of Array.from(liveDqlWidgets)) widget.refresh();
}

// ---------------------------------------------------------------------------
// Widget
// ---------------------------------------------------------------------------

interface DqlModel {
  queryText: string;
  /** Character offsets within the doc (for replace decorations). */
  from: number;
  to: number;
}

export class DqlResultWidget extends WidgetType {
  /** Mounted DOM + owning view, captured at toDOM so refresh() can re-render. */
  private dom: HTMLElement | null = null;
  private view: EditorView | null = null;
  private destroyed = false;

  constructor(
    private readonly queryText: string,
    private readonly runQuery: RunQueryFn | undefined,
    private readonly onOpenLink: OpenLinkFn | undefined,
    private readonly from?: number,
    private readonly to?: number,
    private readonly isLive: boolean = true,
  ) {
    super();
  }

  eq(other: DqlResultWidget): boolean {
    return (
      this.queryText === other.queryText &&
      this.from === other.from &&
      this.to === other.to &&
      this.isLive === other.isLive
    );
  }

  destroy(): void {
    this.destroyed = true;
    liveDqlWidgets.delete(this);
  }

  /** Re-fetch and swap the result in place — the dynamic-widget update path
   *  (vault data changed under a visible block; no doc change to rebuild on).
   *  Current content stays visible until the fresh result lands. */
  refresh(): void {
    if (this.destroyed || !this.dom || !this.dom.isConnected || !this.view) {
      return;
    }
    const view = this.view;
    const content =
      this.dom.querySelector<HTMLElement>('[data-slot="cm-dql-content"]') ??
      this.dom;
    this.fetchInto(content, view, this.queryText);
  }

  /** Async fetch → innerHTML swap. Shared by first load and refresh. */
  private fetchInto(
    content: HTMLElement,
    view: EditorView,
    queryText: string,
  ): void {
    if (!this.runQuery) return;
    this.runQuery(queryText)
      .then((result) => {
        queryCache.set(queryText, result);
        if (
          this.destroyed ||
          !content.isConnected ||
          this.queryText !== queryText
        )
          return;
        content.innerHTML = renderDqlResult(result);
        this.bindLinks(
          (content.closest(".cm-dql-result") as HTMLElement | null) ?? content,
        );
        notifyEditorOfSizeChange(content, view);
      })
      .catch((err) => {
        if (
          this.destroyed ||
          !content.isConnected ||
          this.queryText !== queryText
        )
          return;
        content.innerHTML = `<div class="cm-dql-error">Query error: ${escapeHtml(String(err))}</div>`;
        notifyEditorOfSizeChange(content, view);
      });
  }

  /** Attach a delegated click handler so result links open notes via onOpenLink. */
  private bindLinks(div: HTMLElement): void {
    const onOpenLink = this.onOpenLink;
    if (!onOpenLink) return;
    div.addEventListener("click", (event) => {
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest?.("a.internal-link");
      if (!anchor) return;
      event.preventDefault();
      const name = anchor.getAttribute("data-name") ?? anchor.textContent ?? "";
      if (name) onOpenLink(name.trim());
    });
  }

  toDOM(view: EditorView): HTMLElement {
    const div = document.createElement("div");
    div.className = "cm-dql-result";
    this.dom = div;
    this.view = view;
    liveDqlWidgets.add(this);

    if (this.isLive && this.from !== undefined) {
      const codeBtn = createCodeToggleButton(view, (v) => {
        v.dispatch({
          selection: { anchor: this.from! },
        });
      });
      div.appendChild(codeBtn);
    }

    const content = document.createElement("div");
    content.dataset.slot = "cm-dql-content";
    div.appendChild(content);

    // Synchronous fast path: render from cache
    const cached = queryCache.get(this.queryText);
    if (cached) {
      content.innerHTML = renderDqlResult(cached);
    } else if (this.runQuery) {
      content.innerHTML = '<div class="cm-dql-loading">Loading query…</div>';
      this.fetchInto(content, view, this.queryText);
    } else {
      content.innerHTML =
        '<div class="cm-dql-error">Query engine not available</div>';
    }
    this.bindLinks(div);

    return div;
  }

  /**
   * Ignore all editor events inside the widget: a click must not move the
   * caret into the ```dql block (that collapses the decoration to raw source
   * via `inCursor`), so links stay clickable and only the code toggle reveals
   * the raw text — same contract as the table / mermaid / embed widgets. The
   * widget's own DOM listeners (bindLinks, code toggle) fire normally.
   */
  ignoreEvent(_event: Event): boolean {
    return true;
  }
}

// Note on CM block-widget layout: multi-line block widgets must use
// `block: true` (registry.ts), so CM draws them *between* lines in their own
// block slot. Vertical PADDING on the container is fine (it's inside the box
// and measured), but block widgets must not rely on vertical MARGIN, which
// collapses out of CM's height measurement — prefer padding for spacing.

// BlockWidgetSpec — registered in the live-preview walk.
const matches = (node: SyntaxNodeRef): boolean => node.type.name === "DqlQuery";

interface DqlBlockSpecModel extends DqlModel {
  inCursor: boolean;
}

const parse = (
  state: EditorState,
  node: SyntaxNodeRef,
): DqlBlockSpecModel | null => {
  if (node.type.name !== "DqlQuery") return null;

  const doc = state.doc;
  const startLine = doc.lineAt(node.from);

  // Extract query body (everything between opening and closing fences).
  const endLine = doc.lineAt(node.to);
  const bodyStart = startLine.to + 1;
  const bodyEnd = endLine.from;
  const queryText =
    bodyStart < bodyEnd ? doc.sliceString(bodyStart, bodyEnd).trim() : "";

  if (!queryText) return null;

  const headPos = state.selection.main.head;
  // In reading mode the caret must not collapse the query to raw code; only
  // reveal raw source when actively editing (live preview).
  const inCursor =
    state.facet(renderModeFacet) === "live" &&
    headPos >= node.from &&
    headPos <= node.to;

  return { queryText, from: node.from, to: endLine.to, inCursor };
};

const span = (
  model: DqlBlockSpecModel,
): { from: number; to: number } | null => {
  if (model.inCursor) return null;
  return { from: model.from, to: model.to };
};

const renderWidget = (
  model: DqlBlockSpecModel,
  state: EditorState,
): DqlResultWidget | null => {
  if (model.inCursor) return null;
  return new DqlResultWidget(
    model.queryText,
    state.facet(runQueryFacet),
    state.facet(openLinkFacet),
    model.from,
    model.to,
    state.facet(renderModeFacet) === "live",
  );
};

export const dqlBlockSpec: BlockWidgetSpec<DqlBlockSpecModel> = {
  id: "dql",
  matches,
  parse,
  span,
  render: renderWidget,
};
