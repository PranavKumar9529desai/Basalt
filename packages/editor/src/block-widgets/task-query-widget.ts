import type {
  BlockProbe,
  BlockSource,
  BlockUi,
  BlockWidgetSpec,
  DataState,
} from "./registry";
import { escapeHtml } from "../lib/escape";
import { renderTaskQueryResult } from "./task-query-html";
import {
  bindTaskQueryInteractions,
  type BlockBodyTarget,
} from "./task-query-interactions";
import { revealButton, bindLinkClicks } from "./widget-dom";
import { parseTaskQuery } from "./task-query-parser";
import { projectText } from "../preview/container-prefix";
import type { ParsedTaskQuery } from "./task-query-types";
import type { QueryResult } from "./query-types";
import { rebuildStats } from "../perf/rebuild-stats";

export type {
  TaskQuery,
  ParsedTaskQuery,
  RunTasksQueryFn,
} from "./task-query-types";

export { TASK_WIDGET_THEME } from "./task-query-theme";
export type { QueryResult };

/** A task row's vault location — (path, line) targets the checkbox line. The
 *  feature layer owns the mutation; this package only carries the reference. */
export type TaskRowActionFn = (
  path: string,
  line: number,
) => void | Promise<unknown>;

/** Day is part of the cache key, so a midnight rollover invalidates a mounted
 *  block's data with no timer: the kernel refetches under a new key. */
function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function isTaskFence(probe: BlockProbe): boolean {
  if (probe.bodyLength === 0) return false;
  return (
    probe.node === "TasksQuery" ||
    (probe.node === "FencedCode" && probe.info === "tasks")
  );
}

function taskQueryHtml(
  parsed: ParsedTaskQuery,
  state: DataState<QueryResult>,
  interactive: boolean,
  rowLimit?: number,
): string {
  switch (state.status) {
    case "ready":
      return renderTaskQueryResult(state.value, parsed, { interactive, rowLimit });
    case "error":
      return `<div class="cm-task-error">Task query error: ${escapeHtml(String(state.error))}</div>`;
    case "loading":
      // Keep the previous rows visible while a refresh is in flight.
      return state.previous
        ? renderTaskQueryResult(state.previous, parsed, { interactive, rowLimit })
        : '<div class="cm-task-loading">Loading tasks…</div>';
    default:
      return '<div class="cm-task-error">Task engine not available</div>';
  }
}

/** Stable selector for the element that held focus before an innerHTML swap. */
function focusSelector(el: HTMLElement): string | null {
  const path = el.dataset.path;
  if (!path) return null;
  const line = el.dataset.line ?? "";
  return `[data-path="${path}"][data-line="${line}"]`;
}

/** Re-emit into the existing container: the mounted shell (and its delegated
 *  listeners) survives a data refresh, and so do focus and scroll. */
function swapHtml(container: HTMLElement, html: string): void {
  const scrollTop = container.scrollTop;
  const active = container.contains(document.activeElement)
    ? (document.activeElement as HTMLElement | null)
    : null;
  const selector = active ? focusSelector(active) : null;
  container.innerHTML = html;
  container.scrollTop = scrollTop;
  if (selector) container.querySelector<HTMLElement>(selector)?.focus();
}

interface FenceBody {
  /** Block-relative offset where the fenced body starts (first char after the
   *  opening fence line). */
  start: number;
  /** Block-relative offset of the closing fence line start. */
  end: number;
}

/** Line arithmetic over the block text — the body is whatever lies between the
 *  first and last newline of the node, never a substring search (which would
 *  match text repeated in the opening line). */
function fenceBody(source: BlockSource): FenceBody {
  const first = source.text.indexOf("\n");
  const last = source.text.lastIndexOf("\n");
  if (first < 0 || last <= first) {
    const empty = source.text.length;
    return { start: empty, end: empty };
  }
  return { start: first + 1, end: last };
}

/** The live document seam for `bindTaskQueryInteractions`: body geometry from
 *  the current `BlockSource`, reads projected, writes re-prefixed so a query
 *  inside a callout keeps its `> ` markers. */
function bodyTarget(
  get: () => {
    source: BlockSource;
    ui: BlockUi<QueryResult>;
  },
): BlockBodyTarget {
  return {
    lineAt(pos) {
      const { source } = get();
      const { start, end } = fenceBody(source);
      return pos <= 0
        ? { from: 0, to: start - 1 }
        : { from: end, to: source.text.length };
    },
    sliceString(from, to) {
      const { source } = get();
      const { start, end } = fenceBody(source);
      const rawFrom = Math.max(0, Math.min(from, end));
      const rawTo = Math.max(rawFrom, Math.min(to, end));
      // The toolbar reads the whole body.
      if (rawFrom <= start && rawTo >= end) return source.body;
      return projectText(source.prefix, source.text.slice(rawFrom, rawTo));
    },
    edit(change) {
      const { source, ui } = get();
      const { start, end } = fenceBody(source);
      if (change.from !== start || change.to !== end) return false;
      // Whole-line body range: rebuild the raw block and let the source
      // re-apply the container prefix to every continuation line.
      const raw = source.write(
        source.text.slice(0, start) + change.insert + source.text.slice(end),
      );
      return ui.edit({ from: 0, to: source.text.length, insert: raw });
    },
  };
}

export const taskQueryBlockSpec: BlockWidgetSpec<QueryResult> = {
  id: "tasks",
  claim: isTaskFence,
  fetch(source, host) {
    if (!host.runTasksQuery) return null;
    const parsed = parseTaskQuery(source.body);
    return {
      key: `${todayKey()}::${source.body}`,
      load: async (signal) => {
        const result = await host.runTasksQuery!(parsed.query);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      },
    };
  },
  mount(source, ui) {
    rebuildStats.toDom += 1;
    const el = document.createElement("div");
    el.className = "cm-task-result";

    const interactive = source.mode === "live";
    if (interactive) el.appendChild(revealButton(ui));

    const content = document.createElement("div");
    content.className = "cm-task-content";
    content.dataset.slot = "cm-task-content";
    el.appendChild(content);

    let cur = source;
    let liveUi = ui;
    let rowLimit = source.mode === "document" ? Infinity : 100;
    // Block-relative: the kernel maps these through the live span, so a reuse
    // without `updateDOM` cannot leave stale absolute offsets behind.
    const range = { from: 0, to: source.text.length };
    // Mutated in place: the binding below closes over both objects, so toolbar
    // actions always read the latest parse and span without re-binding.
    const parsed = parseTaskQuery(source.body);

    const paint = () => {
      swapHtml(
        content,
        taskQueryHtml(parsed, liveUi.state, cur.mode === "live", rowLimit),
      );
    };
    const expand = (event: Event) => {
      if (!(event.target instanceof Element) || !event.target.closest("[data-tq-show-more]")) return;
      rowLimit += 100;
      paint();
    };
    el.addEventListener("click", expand);
    paint();

    const unbind = bindTaskQueryInteractions(
      el,
      bodyTarget(() => ({ source: cur, ui: liveUi })),
      range,
      parsed,
      {
        onToggleTask: ui.host.onToggleTask,
        onEditTask: ui.host.onEditTask,
        onOpenLink: ui.host.openLink,
      },
    );

    const unbindLinks = bindLinkClicks(el, ui.host.openLink);

    ui.onDispose(() => {
      unbind();
      unbindLinks();
      el.removeEventListener("click", expand);
    });

    return {
      el,
      update(next, nextUi) {
        cur = next;
        liveUi = nextUi;
        range.from = 0;
        range.to = next.text.length;
        Object.assign(parsed, parseTaskQuery(next.body));
        paint();
      },
    };
  },
  // Usually a multi-line result; a concrete estimate beats -1 (CM measures the
  // real height once mounted).
  height: () => 120,
  events: "own",
};
