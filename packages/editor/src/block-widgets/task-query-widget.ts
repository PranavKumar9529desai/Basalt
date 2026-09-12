import { Facet, type EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { BlockWidgetSpec } from "./registry";
import { renderModeFacet } from "../preview/render-mode";
import { createCodeToggleButton } from "./code-toggle-button";
import { escapeHtml, notifyViewOfSizeChange } from "./utils";
import { renderTaskQueryResult } from "./task-query-html";
import { parseTaskQuery } from "./task-query-parser";
import type { ParsedTaskQuery, RunTasksQueryFn } from "./task-query-types";
import type { OpenLinkFn, QueryResult, TypedValue } from "./dql-types";
import { openLinkFacet } from "./dql-widget";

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
export type TaskRowActionFn = (path: string, line: number) => void;

/**
 * Render context for the task-widget island host (island architecture: the
 * editor emits a DOM shell + row DOM, the app mounts React/shadcn controls
 * into it AFTER the decoration walk — React never runs on the typing path,
 * ADR-019 gate untouched).
 */
export interface TaskQueryIslandCtx {
  /** The editor view this widget belongs to (toolbar edits dispatch through it). */
  view: EditorView;
  /** Parsed ```tasks instructions + display options for this block. */
  parsed: ParsedTaskQuery;
  /** Latest query result; null while loading or after an error. */
  result: QueryResult | null;
  /** Fetch error, when the last run failed (shown instead of loading). */
  error?: string;
  /** Live-preview surface vs reading/preview — read-only surfaces hide controls. */
  isLive: boolean;
  /** ```` ```tasks ```` fence offsets — toolbar edits and edit-query jump here. */
  from: number;
  to: number;
  /** Row-action seams injected by the feature layer (null in read-only views). */
  onToggleTask?: TaskRowActionFn;
  onEditTask?: TaskRowActionFn;
  /** Open a note by name from a row backlink or the row menu. */
  onOpenLink?: OpenLinkFn;
}

/** Mount (or update) React islands for a task-widget container; returns the
 *  cleanup that unmounts what this call mounted. Shell + rows stay DOM. */
export type MountTaskQueryIslandsFn = (
  container: HTMLElement,
  ctx: TaskQueryIslandCtx,
) => () => void;

/**
 * Dependency facet — the feature layer injects the island host so
 * `packages/editor` never sees React (same seam as `getTasksQueryFacet`).
 * Facet absent = this widget renders DOM-only, exactly as before.
 */
export const taskQueryRendererFacet = Facet.define<
  MountTaskQueryIslandsFn | undefined,
  MountTaskQueryIslandsFn | undefined
>({ combine: (values) => values[0] });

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

// Result cache keyed by date + normalized body — relative dates ("this week")
// resolve against "today", so results expire at midnight.
const taskCache = new Map<string, QueryResult>();

export function clearTaskQueryCache(): void {
  taskCache.clear();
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
  /** Cleanup from the latest island mount; run on re-mount and on destroy(). */
  private islandCleanup: (() => void) | null = null;

  /** Monotonic mount generation. Bumped on every schedule and on destroy so a
   *  superseded (or destroyed) widget's pending deferred mount never rains on
   *  a container CM already replaced. */
  private islandEpoch = 0;

  /** True once CM destroys this widget — no further mounts may be scheduled. */
  private destroyed = false;

  constructor(
    private readonly body: string,
    private readonly runTasks: RunTasksQueryFn | undefined,
    private readonly onOpenLink: OpenLinkFn | undefined,
    private readonly from?: number,
    private readonly to?: number,
    private readonly isLive: boolean = true,
    private readonly mountIslands?: MountTaskQueryIslandsFn,
    private readonly onToggleTask?: TaskRowActionFn,
    private readonly onEditTask?: TaskRowActionFn,
  ) {
    super();
  }

  eq(other: TaskQueryWidget): boolean {
    return (
      this.body === other.body &&
      this.from === other.from &&
      this.to === other.to &&
      this.isLive === other.isLive &&
      this.mountIslands === other.mountIslands &&
      this.onToggleTask === other.onToggleTask &&
      this.onEditTask === other.onEditTask
    );
  }

  /** Schedule an island-host mount for this widget's container, tearing down
   *  any previous mount first — content swaps rebuild the DOM, so roots bound
   *  to the old tree must die. The mount is deferred with queueMicrotask so the
   *  synchronous decoration walk stays DOM-only (ADR-019 typing gate), and
   *  guarded so a superseded/destroyed widget never mounts into a detached or
   *  replaced container. */
  private scheduleIslandMount(
    div: HTMLElement,
    view: EditorView,
    parsed: ParsedTaskQuery,
    result: QueryResult | null,
    error?: string,
  ): void {
    if (this.destroyed) return;
    const epoch = ++this.islandEpoch;
    queueMicrotask(() => {
      if (epoch !== this.islandEpoch) return; // superseded or destroyed
      if (!div.isConnected) return; // replaced / scrolled away meanwhile
      this.islandCleanup?.();
      this.islandCleanup = null;
      const mount = this.mountIslands;
      if (!mount) return;
      const ctx: TaskQueryIslandCtx = {
        view,
        parsed,
        result,
        error,
        isLive: this.isLive,
        from: this.from ?? 0,
        to: this.to ?? 0,
        onToggleTask: this.onToggleTask,
        onEditTask: this.onEditTask,
        onOpenLink: this.onOpenLink,
      };
      this.islandCleanup = mount(div, ctx) ?? null;
    });
  }

  /**
   * CM removes this widget's DOM (scroll-away, rebuild, mode switch): tear
   * down its React islands. Deferred via queueMicrotask so an in-flight
   * microtask render never races an unmount (observed in EditorView.tsx).
   */
  destroy(_dom: HTMLElement): void {
    this.destroyed = true;
    this.islandEpoch++; // cancel any pending scheduled mount
    const cleanup = this.islandCleanup;
    this.islandCleanup = null;
    if (cleanup) queueMicrotask(cleanup);
  }

  toDOM(view: EditorView): HTMLElement {
    const div = document.createElement("div");
    div.className = "cm-task-result";

    if (this.isLive && this.from !== undefined) {
      const codeBtn = createCodeToggleButton(view, (v) => {
        v.dispatch({
          selection: { anchor: this.from! },
        });
      });
      div.appendChild(codeBtn);
    }

    const parsed = parseTaskQuery(this.body);
    const cacheKey = `${todayKey()}::${this.body}`;
    const cached = taskCache.get(cacheKey);

    const content = document.createElement("div");

    if (this.mountIslands) {
      // Host present (live preview in the app): the React/shadcn
      // TaskQueryBlock owns the whole content subtree — the shell is just
      // the slide-in slot it mounts into. Fetch + scheduling otherwise
      // mirror the DOM path below.
      content.className = "cm-task-content";
      content.dataset.slot = "cm-task-content";
      div.appendChild(content);
      this.scheduleIslandMount(div, view, parsed, cached ?? null);
      this.fetchAndMount(div, view, parsed, cacheKey);
      return div;
    }

    // No host (reading mode / search preview / PDF export): DOM-only shell.
    if (cached) {
      content.innerHTML = renderTaskQueryResult(cached, parsed);
      div.appendChild(content);
      this.bindLinks(div);
      return div;
    }

    content.innerHTML = '<div class="cm-task-loading">Loading tasks…</div>';
    div.appendChild(content);
    this.bindLinks(div);

    if (this.runTasks) {
      const body = this.body;
      this.runTasks(parsed.query)
        .then((result) => {
          taskCache.set(cacheKey, result);
          if (!div.isConnected || this.body !== body) return;
          content.innerHTML = renderTaskQueryResult(result, parsed);
          this.bindLinks(div);
          notifyViewOfSizeChange(div, view);
        })
        .catch((err) => {
          if (!div.isConnected || this.body !== body) return;
          content.innerHTML = `<div class="cm-task-error">Task query error: ${escapeHtml(String(err))}</div>`;
          notifyViewOfSizeChange(div, view);
        });
    } else {
      content.innerHTML =
        '<div class="cm-task-error">Task engine not available</div>';
    }

    return div;
  }

  /** Fetch the query and re-schedule the React mount with the latest result —
   *  the host-present counterpart of the DOM path's innerHTML updates. */
  private fetchAndMount(
    div: HTMLElement,
    view: EditorView,
    parsed: ParsedTaskQuery,
    cacheKey: string,
  ): void {
    if (!this.runTasks) {
      this.scheduleIslandMount(
        div,
        view,
        parsed,
        null,
        "Task engine not available",
      );
      return;
    }
    const body = this.body;
    this.runTasks(parsed.query)
      .then((result) => {
        taskCache.set(cacheKey, result);
        if (!div.isConnected || this.body !== body) return;
        this.scheduleIslandMount(div, view, parsed, result);
        notifyViewOfSizeChange(div, view);
      })
      .catch((err) => {
        if (!div.isConnected || this.body !== body) return;
        this.scheduleIslandMount(
          div,
          view,
          parsed,
          null,
          `Task query error: ${String(err)}`,
        );
        notifyViewOfSizeChange(div, view);
      });
  }

  /** Delegated click handler so backlinks open notes via onOpenLink. */
  private bindLinks(div: HTMLElement): void {
    const onOpenLink = this.onOpenLink;
    if (!onOpenLink) return;
    div.addEventListener("click", (event) => {
      const anchor = (event.target as HTMLElement | null)?.closest?.(
        "a.internal-link",
      );
      if (!anchor) return;
      event.preventDefault();
      const name = anchor.getAttribute("data-name") ?? anchor.textContent ?? "";
      if (name) onOpenLink(name.trim());
    });
  }

  /**
   * Ignore all editor events inside the widget: a click must not move the
   * caret into the ```tasks block (that collapses the decoration to raw
   * source via `inCursor`), so checkboxes / row actions / links stay
   * interactive and only the code toggle reveals the raw text — same contract
   * as the table / mermaid / embed widgets. The widget's own DOM listeners
   * (bindLinks, island handlers, code toggle) fire normally.
   */
  ignoreEvent() {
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
    state.facet(taskQueryRendererFacet),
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
