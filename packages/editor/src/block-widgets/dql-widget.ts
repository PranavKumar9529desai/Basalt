import type { BlockProbe, BlockWidgetSpec, DataState } from "./registry";
import type { QueryResult } from "./query-types";
import { escapeHtml } from "../lib/escape";
import { renderDqlResult } from "./dql-html";
import { bindLinkClicks, revealButton } from "./widget-dom";
import { rebuildStats } from "../perf/rebuild-stats";

export type { RunQueryFn } from "./dql-types";
export { DQL_WIDGET_THEME } from "./dql-theme";

function isDqlFence(probe: BlockProbe): boolean {
  if (probe.bodyLength === 0) return false;
  return (
    probe.node === "DqlQuery" ||
    (probe.node === "FencedCode" && probe.info === "dql")
  );
}

function dqlHtml(
  state: DataState<QueryResult>,
  interactive: boolean,
  rowLimit: number,
): string {
  const options = { interactive, rowLimit };
  switch (state.status) {
    case "ready":
      return renderDqlResult(state.value, options);
    case "error":
      return `<div class="cm-dql-error">Query error: ${escapeHtml(String(state.error))}</div>`;
    case "loading":
      // Keep the previous result visible while a refresh is in flight.
      return state.previous
        ? renderDqlResult(state.previous, options)
        : '<div class="cm-dql-loading">Loading query…</div>';
    default:
      return '<div class="cm-dql-error">Query engine not available</div>';
  }
}

export const dqlBlockSpec: BlockWidgetSpec<QueryResult> = {
  id: "dql",
  claim: isDqlFence,
  fetch(source, host) {
    if (!host.runQuery) return null;
    return {
      key: `dql:${source.body}`,
      // The kernel aborts the superseded handle; the post-await check makes a
      // late resolve from an older key impossible to publish.
      load: async (signal) => {
        const result = await host.runQuery!(source.body);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      },
    };
  },
  mount(source, ui) {
    rebuildStats.toDom += 1;
    const el = document.createElement("div");
    el.className = "cm-dql-result";

    if (source.mode === "live") el.appendChild(revealButton(ui));

    const content = document.createElement("div");
    content.dataset.slot = "cm-dql-content";
    el.appendChild(content);

    let liveUi = ui;
    const interactive = source.mode === "live";
    let rowLimit = source.mode === "document" ? Infinity : 100;
    const paint = () => {
      const scrollTop = content.scrollTop;
      content.innerHTML = dqlHtml(liveUi.state, interactive, rowLimit);
      content.scrollTop = scrollTop;
    };
    const expand = (event: Event) => {
      if (
        !(event.target instanceof Element) ||
        !event.target.closest(".cm-dql-show-more")
      ) {
        return;
      }
      rowLimit += 100;
      paint();
    };
    el.addEventListener("click", expand);
    paint();

    const unbindLinks = bindLinkClicks(el, ui.host.openLink);
    ui.onDispose(() => {
      unbindLinks();
      el.removeEventListener("click", expand);
    });

    return {
      el,
      update(_next, nextUi) {
        liveUi = nextUi;
        paint();
      },
    };
  },
  // Result height is unknowable before the query runs (and changes on
  // reindex), so this is a constant — never a cached measurement.
  height: () => 64,
  events: "own",
};
