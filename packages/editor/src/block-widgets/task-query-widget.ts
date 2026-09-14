import { Facet, type EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { BlockWidgetSpec } from "./registry";
import { renderModeFacet } from "../preview/render-mode";
import { createCodeToggleButton } from "./code-toggle-button";
import { escapeHtml, notifyEditorOfSizeChange } from "./utils";
import { renderTaskQueryResult } from "./task-query-html";
import { bindTaskQueryInteractions } from "./task-query-interactions";
import { parseTaskQuery } from "./task-query-parser";
import type { ParsedTaskQuery, RunTasksQueryFn } from "./task-query-types";
import type { OpenLinkFn, QueryResult, TypedValue } from "./dql-types";
import { openLinkFacet, refreshDqlWidgets } from "./dql-widget";

export type {
  TaskQuery,
  TaskFilter,
  TaskSort,
  TaskDisplayOptions,
  ParsedTaskQuery,
  RunTasksQueryFn,
} from "./task-query-types";
export { parseTaskQuery } from "./task-query-parser";
export { TASK_WIDGET_THEME } from "./task-query-theme";
export type { TypedValue, QueryResult };

/**
 * Dependency facet — injected by the feature layer so this package stays pure
 * (no Tauri/IPC inside packages/, ADR-007). Calls the `get_tasks` command.
 */
export const getTasksQueryFacet = Facet.define<
  RunTasksQueryFn | undefined,
  RunTasksQueryFn | undefined
>({
  combine: (values) => values[0],
});

/**
 * A task row's vault location — (path, line) targets the checkbox line the
 * engine-reported row points at. The feature layer owns the mutation (IPC /
 * edit modal); this package only carries the reference.
 */
export type TaskRowActionFn = (
  path: string,
  line: number,
) => void | Promise<unknown>;

/** Dependency facet — toggle a task's checkbox at (path, line). */
export const onToggleTaskFacet = Facet.define<
  TaskRowActionFn | undefined,
  TaskRowActionFn | undefined
>({ combine: (values) => values[0] });

/** Dependency facet — open the task-edit modal for (path, line). */
export const onEditTaskFacet = Facet.define<
  TaskRowActionFn | undefined,
  TaskRowActionFn | undefined
>({ combine: (values) => values[0] });

const taskCache = new Map<string, QueryResult>();

export function clearTaskQueryCache(): void {
  taskCache.clear();
}

/**
 * Live task widgets (mounted, viewport-visible) — refreshed in place by
 * `refreshTaskQueryWidgets()` when vault data changes. Widgets register in
 * toDOM and unregister in destroy, so the set holds exactly the drawn
 * instances across all views.
 */
const liveTaskWidgets = new Set<TaskQueryWidget>();

export function refreshTaskQueryWidgets(): void {
  for (const widget of Array.from(liveTaskWidgets)) widget.refresh();
}

/**
 * Refresh every live data-driven block widget (tasks + DQL) in place after a
 * vault change. The feature layer calls this in its vault-change handler; the
 * widgets own their DOM and re-fetch/re-render themselves (dynamic-widget
 * model — no decoration rebuild, no cache-busting round-trip).
 */
export function refreshBlockWidgets(): void {
  refreshTaskQueryWidgets();
  refreshDqlWidgets();
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

interface TaskBlockModel {
  /** Raw instruction body between fences (cache + parse input). */
  body: string;
  /** Character offsets within the doc (used by the code toggle button). */
  from: number;
  to: number;
}

export class TaskQueryWidget extends WidgetType {
  /** Mounted shell + owning view, captured at toDOM so refresh() can re-render. */
  private dom: HTMLElement | null = null;
  private view: EditorView | null = null;
  private content: HTMLElement | null = null;
  /** Monotonic fetch generation — the newest refresh wins over late resolves. */
  private fetchGen = 0;
  /** Cleanup from the latest interaction binding; run on destroy(). */
  private unbind: (() => void) | null = null;

  /** True once CM destroys this widget — no further mounts may be scheduled. */
  private destroyed = false;

  constructor(
    private readonly body: string,
    private readonly runTasks: RunTasksQueryFn | undefined,
    private readonly onOpenLink: OpenLinkFn | undefined,
    private readonly from?: number,
    private readonly to?: number,
    private readonly isLive: boolean = true,
    private readonly onToggleTask?: TaskRowActionFn,
    private readonly onEditTask?: TaskRowActionFn,
  ) {
    super();
  }

  /** A toolbar rewrite changes the body (and often the span); without the
   *  body/position comparison CM6 reuses this widget's DOM and keeps
   *  stale rows after a `view.dispatch` filter change. Toggles ride the
   *  IPC → refresh() path, which is why they stayed instant. */
  eq(other: TaskQueryWidget): boolean {
    return (
      this.body === other.body &&
      this.from === other.from &&
      this.to === other.to &&
      this.isLive === other.isLive &&
      this.onToggleTask === other.onToggleTask &&
      this.onEditTask === other.onEditTask
    );
  }

  /**
   * Re-fetch and re-render in place when vault data changed under a visible
   * block — the dynamic-widget update path. Rows live in OTHER files, so no
   * doc change exists to rebuild on: the widget updates itself and re-binds
   * its interactive surface. Current content stays visible until the fetch
   * lands.
   */
  refresh(): void {
    if (this.destroyed || !this.dom || !this.dom.isConnected || !this.view) {
      return;
    }
    const view = this.view;
    const div = this.dom;
    const parsed = parseTaskQuery(this.body);
    const cacheKey = `${todayKey()}::${this.body}`;
    const content =
      this.content ??
      div.querySelector<HTMLElement>('[data-slot="cm-task-content"]') ??
      div;
    this.fetchDomInto(content, div, view, cacheKey, parsed);
  }

  /** DOM-path fetch → innerHTML swap. Shared by first load and refresh(); the
   *  generation guard makes the newest fetch win over late resolves. */
  private fetchDomInto(
    content: HTMLElement,
    div: HTMLElement,
    view: EditorView,
    cacheKey: string,
    parsed: ParsedTaskQuery,
  ): void {
    if (!this.runTasks) return;
    const gen = ++this.fetchGen;
    const body = this.body;
    this.runTasks(parsed.query)
      .then((result) => {
        if (gen !== this.fetchGen) return; // superseded by a newer refresh
        taskCache.set(cacheKey, result);
        if (this.destroyed || !content.isConnected || this.body !== body)
          return;
        content.innerHTML = renderTaskQueryResult(result, parsed, {
          interactive: this.isLive,
        });
        this.bindContent(div, view, parsed);
        notifyEditorOfSizeChange(div, view);
      })
      .catch((err) => {
        if (gen !== this.fetchGen) return;
        if (this.destroyed || !content.isConnected || this.body !== body)
          return;
        content.innerHTML = `<div class="cm-task-error">Task query error: ${escapeHtml(String(err))}</div>`;
        notifyEditorOfSizeChange(div, view);
      });
  }

  /** CM removes this widget's DOM (scroll-away, rebuild, mode switch): drop
   *  the registry entry and release the interaction listeners. */
  destroy(): void {
    this.destroyed = true;
    liveTaskWidgets.delete(this);
    this.unbind?.();
    this.unbind = null;
  }

  toDOM(view: EditorView): HTMLElement {
    const div = document.createElement("div");
    div.className = "cm-task-result";
    this.dom = div;
    this.view = view;
    liveTaskWidgets.add(this);

    if (this.isLive && this.from !== undefined) {
      const codeBtn = createCodeToggleButton(view, (v) => {
        v.dispatch({
          selection: { anchor: this.from! },
        });
      });
      div.appendChild(codeBtn);
    }

    const content = document.createElement("div");
    content.className = "cm-task-content";
    content.dataset.slot = "cm-task-content";
    div.appendChild(content);
    this.content = content;

    const parsed = parseTaskQuery(this.body);
    const cacheKey = `${todayKey()}::${this.body}`;
    const cached = taskCache.get(cacheKey);

    // One path for every surface: reading/search/PDF render static HTML,
    // live preview renders the interactive surface (toolbar + row menus +
    // button checkboxes) through the same emitter.
    if (cached) {
      content.innerHTML = renderTaskQueryResult(cached, parsed, {
        interactive: this.isLive,
      });
      this.bindContent(div, view, parsed);
    } else if (this.runTasks) {
      content.innerHTML = '<div class="cm-task-loading">Loading tasks…</div>';
      this.fetchDomInto(content, div, view, cacheKey, parsed);
    } else {
      content.innerHTML =
        '<div class="cm-task-error">Task engine not available</div>';
    }

    return div;
  }

  /** Delegated click handler so backlinks open notes via onOpenLink.
   *  Returns the cleanup that detaches it. */
  private bindLinks(div: HTMLElement): () => void {
    const onOpenLink = this.onOpenLink;
    if (!onOpenLink) return () => {};
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as HTMLElement | null)?.closest?.(
        "a.internal-link",
      );
      if (!anchor) return;
      event.preventDefault();
      const name = anchor.getAttribute("data-name") ?? anchor.textContent ?? "";
      if (name) onOpenLink(name.trim());
    };
    div.addEventListener("click", onClick);
    return () => div.removeEventListener("click", onClick);
  }

  /**
   * Bind the interactive surface (toolbar / checkboxes / row menus) and the
   * backlink handlers for a freshly rendered subtree. Delegated listeners
   * live on the shell div, so innerHTML swaps keep them; re-binding replaces
   * the previous set so refreshes never stack handlers.
   */
  private bindContent(
    div: HTMLElement,
    view: EditorView,
    parsed: ParsedTaskQuery,
  ): void {
    this.unbind?.();
    const cleanups: Array<() => void> = [this.bindLinks(div)];
    if (this.isLive && this.from !== undefined && this.to !== undefined) {
      cleanups.push(
        bindTaskQueryInteractions(div, view, this.from, this.to, parsed, {
          onToggleTask: this.onToggleTask,
          onEditTask: this.onEditTask,
          onOpenLink: this.onOpenLink,
        }),
      );
    }
    this.unbind = () => {
      for (const cleanup of cleanups) cleanup();
    };
  }

  /**
   * Ignore all editor events inside the widget: a click must not move the
   * caret into the ```tasks block (that collapses the decoration to raw
   * source via `inCursor`), so checkboxes / row actions / links stay
   * interactive and only the code toggle reveals the raw text — same contract
   * as the table / mermaid / embed widgets. The widget's own DOM listeners
   * (bindLinks, the interaction handlers, code toggle) fire normally.
   */
  ignoreEvent(_event: Event): boolean {
    return true;
  }
}

const matches = (node: SyntaxNodeRef): boolean =>
  node.type.name === "TasksQuery";

interface TaskBlockSpecModel extends TaskBlockModel {
  inCursor: boolean;
}

const parse = (
  state: EditorState,
  node: SyntaxNodeRef,
): TaskBlockSpecModel | null => {
  if (node.type.name !== "TasksQuery") return null;

  const doc = state.doc;
  const startLine = doc.lineAt(node.from);
  const endLine = doc.lineAt(node.to);
  const bodyStart = startLine.to + 1;
  const bodyEnd = endLine.from;
  const body =
    bodyStart < bodyEnd ? doc.sliceString(bodyStart, bodyEnd).trim() : "";

  if (!body) return null;

  const headPos = state.selection.main.head;
  const inCursor =
    state.facet(renderModeFacet) === "live" &&
    headPos >= node.from &&
    headPos <= node.to;

  return { body, from: node.from, to: endLine.to, inCursor };
};

const span = (
  model: TaskBlockSpecModel,
): { from: number; to: number } | null => {
  if (model.inCursor) return null;
  return { from: model.from, to: model.to };
};

const renderWidget = (
  model: TaskBlockSpecModel,
  state: EditorState,
): TaskQueryWidget | null => {
  if (model.inCursor) return null;
  return new TaskQueryWidget(
    model.body,
    state.facet(getTasksQueryFacet),
    state.facet(openLinkFacet),
    model.from,
    model.to,
    state.facet(renderModeFacet) === "live",
    state.facet(onToggleTaskFacet),
    state.facet(onEditTaskFacet),
  );
};

export const taskQueryBlockSpec: BlockWidgetSpec<TaskBlockSpecModel> = {
  id: "tasks",
  matches,
  parse,
  span,
  render: renderWidget,
};

export type { ParsedTaskQuery as TaskParsedQuery }; // compatibility alias
