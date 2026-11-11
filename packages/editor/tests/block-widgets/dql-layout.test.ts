/**
 * DQL widget layout + data-plane regressions.
 *
 * The widget no longer owns a view or a module cache: `ui.measure()` replaces
 * the old `requestMeasure` notification, and the kernel guarantees that a
 * superseded request can never publish. These tests drive the spec directly
 * through mount/fetch, plus one decoration-shape check on the real build.
 */
import { describe, expect, it, vi, afterEach } from "vitest";
import { EditorState } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import type { EditorView } from "@codemirror/view";
import { dqlBlockSpec } from "../../src/block-widgets/dql-widget";
import type { QueryResult } from "../../src/block-widgets/query-types";
import type { DataState } from "../../src/block-widgets/registry";
import {
  blockHostFacet,
  blockWidgetSpecsFacet,
} from "../../src/block-widgets/registry";
import { blockSource, blockUi } from "../_helpers/block-widget";
import { EmbedMediaWidget } from "../../src/input/embed-media";
import { commonBlockWidgetExtensions } from "../../src/editor-groups";
import { livePreviewPlugin } from "../../src/preview/live-preview";
import { buildPreviewState } from "../../src/preview/collector";
import { basaltMarkdownExtensions } from "../_helpers";

function mockView(): {
  view: EditorView;
  requestMeasure: ReturnType<typeof vi.fn>;
} {
  const requestMeasure = vi.fn();
  const view = { requestMeasure } as unknown as EditorView;
  return { view, requestMeasure };
}

const TABLE_RESULT: QueryResult = {
  columns: [
    { name: "File", type: "link" },
    { name: "Status", type: "text" },
  ],
  rows: [
    [
      { type: "link", name: "Note A", path: "docs/note-a.md" },
      { type: "text", value: "Done" },
    ],
    [
      { type: "link", name: "Note B", path: "docs/note-b.md" },
      { type: "text", value: "WIP" },
    ],
  ],
  total: 2,
};

const QUERY = 'TABLE FROM "docs"';

const makeSource = (body = QUERY, over = {}) =>
  blockSource("dql", body, over);

const READY: DataState<QueryResult> = { status: "ready", value: TABLE_RESULT };

describe("dqlBlockSpec", () => {
  afterEach(() => document.body.replaceChildren());

  it("claims dql fences with a body only", () => {
    const claim = dqlBlockSpec.claim;
    expect(
      claim({ node: "FencedCode", info: "dql", bodyLength: 5, raw: false }),
    ).toBe(true);
    expect(
      claim({ node: "DqlQuery", info: "", bodyLength: 5, raw: false }),
    ).toBe(true);
    expect(
      claim({ node: "FencedCode", info: "tasks", bodyLength: 5, raw: false }),
    ).toBe(false);
    expect(
      claim({ node: "FencedCode", info: "dql", bodyLength: 0, raw: false }),
    ).toBe(false);
  });

  it("mounts the ready result", () => {
    const { ui } = blockUi(READY, {});
    const mounted = dqlBlockSpec.mount(makeSource(), ui);
    expect(mounted.el.className).toBe("cm-dql-result");
    expect(mounted.el.innerHTML).toContain("cm-dql-table");
    expect(mounted.el.innerHTML).toContain("Note A");
  });

  it("keeps the previous result visible while a refresh is in flight", () => {
    const refreshing = blockUi<QueryResult>(
      { status: "loading", previous: TABLE_RESULT },
      {},
    );
    expect(
      dqlBlockSpec.mount(makeSource(), refreshing.ui).el.innerHTML,
    ).toContain("Note A");

    const cold = blockUi<QueryResult>({ status: "loading" }, {});
    expect(
      dqlBlockSpec.mount(makeSource(), cold.ui).el.innerHTML,
    ).toContain("cm-dql-loading");
  });

  it("paints an error state when the engine rejects", () => {
    const { ui } = blockUi<QueryResult>(
      { status: "error", error: new Error("boom") },
      {},
    );
    expect(
      dqlBlockSpec.mount(makeSource(), ui).el.innerHTML,
    ).toContain("Query error: Error: boom");
  });

  it("re-emits into the same element on a data refresh", () => {
    const loading = blockUi<QueryResult>({ status: "loading" }, {});
    const mounted = dqlBlockSpec.mount(makeSource(), loading.ui);
    const el = mounted.el;
    document.body.appendChild(el);
    expect(el.innerHTML).toContain("cm-dql-loading");

    const ready = blockUi<QueryResult>(READY, {});
    mounted.update!(makeSource(), ready.ui);

    expect(mounted.el).toBe(el);
    expect(el.innerHTML).toContain("cm-dql-table");
    expect(loading.disposers).toHaveLength(1);
  });

  it("renders the code toggle in live mode only", () => {
    const live = blockUi(READY, {});
    expect(
      dqlBlockSpec
        .mount(makeSource(QUERY, { mode: "live" }), live.ui)
        .el.querySelector(".cm-code-btn-toggle"),
    ).not.toBeNull();

    const reading = blockUi(READY, {});
    expect(
      dqlBlockSpec
        .mount(makeSource(QUERY, { mode: "reading" }), reading.ui)
        .el.querySelector(".cm-code-btn-toggle"),
    ).toBeNull();
  });

  it("returns no request without a query engine", () => {
    expect(dqlBlockSpec.fetch!(makeSource(), {})).toBeNull();
  });

  it("shows the engine-missing box for the idle state", () => {
    const { ui } = blockUi<QueryResult>({ status: "idle" }, {});
    expect(
      dqlBlockSpec.mount(makeSource(), ui).el.innerHTML,
    ).toContain("Query engine not available");
  });

  it("keys the request by query text so identical queries dedupe", () => {
    const runQuery = vi.fn().mockResolvedValue(TABLE_RESULT);
    const a = dqlBlockSpec.fetch!(makeSource(), { runQuery })!;
    const b = dqlBlockSpec.fetch!(makeSource(), { runQuery })!;
    expect(a.key).toBe(b.key);
    expect(a.key).toContain(QUERY);
    expect(runQuery).not.toHaveBeenCalled();
  });
});

describe("DQL late-resolve regression", () => {
  it("discards an older query that resolves after a newer one", async () => {
    const pending: Array<(result: QueryResult) => void> = [];
    const runQuery = vi.fn(
      () => new Promise<QueryResult>((resolve) => pending.push(resolve)),
    );

    const older = dqlBlockSpec.fetch!(
      makeSource('TABLE FROM "old"'),
      { runQuery },
    )!;
    const newer = dqlBlockSpec.fetch!(
      makeSource('TABLE FROM "new"'),
      { runQuery },
    )!;
    expect(older.key).not.toBe(newer.key);

    const olderAbort = new AbortController();
    const newerAbort = new AbortController();
    const olderLoad = older.load(olderAbort.signal);
    const newerLoad = newer.load(newerAbort.signal);

    // Newer query wins first...
    pending[1](TABLE_RESULT);
    await expect(newerLoad).resolves.toBe(TABLE_RESULT);

    // ...then the superseded one lands. The kernel has already aborted it, so
    // its value can never be published over the newer state.
    olderAbort.abort();
    pending[0](TABLE_RESULT);
    await expect(olderLoad).rejects.toThrow(/aborted/);
  });
});

describe("EmbedMediaWidget layout notification", () => {
  it("calls requestMeasure when a lazy image finishes loading", () => {
    const { view, requestMeasure } = mockView();
    const widget = new EmbedMediaWidget("asset.png", "asset.png");
    const dom = widget.toDOM(view);

    const img = dom.querySelector("img");
    expect(img).not.toBeNull();
    expect(requestMeasure).not.toHaveBeenCalled();

    img!.dispatchEvent(new Event("load"));
    expect(requestMeasure).toHaveBeenCalled();
  });

  it("renders code toggle button in live mode but omits it in reading mode", () => {
    const { view } = mockView();
    const liveWidget = new EmbedMediaWidget(
      "asset.png",
      "asset.png",
      0,
      10,
      true,
    );
    const liveDom = liveWidget.toDOM(view);
    expect(liveDom.querySelector(".cm-code-btn-toggle")).not.toBeNull();

    const readingWidget = new EmbedMediaWidget(
      "asset.png",
      "asset.png",
      0,
      10,
      false,
    );
    const readingDom = readingWidget.toDOM(view);
    expect(readingDom.querySelector(".cm-code-btn-toggle")).toBeNull();
  });

  it("adopts shifted from/to spans in eq() when content matches so edits above do not tear down DOM", () => {
    const embedA = new EmbedMediaWidget("asset.png", "asset.png", 5, 20, true);
    const embedB = new EmbedMediaWidget("asset.png", "asset.png", 12, 27, true);
    expect(embedA.eq(embedB)).toBe(true);
    expect(embedA.from).toBe(12);
    expect(embedA.to).toBe(27);
  });

  it("applies parsed dimensions, aspect ratio, and alt text to DOM elements", () => {
    const { view } = mockView();
    const widget = new EmbedMediaWidget("asset.png", "asset.png", 0, 10, true, {
      width: 450,
      height: 300,
      alt: "Diagram",
    });
    const dom = widget.toDOM(view);
    const img = dom.querySelector("img")!;
    expect(img).not.toBeNull();
    expect(img.getAttribute("width")).toBe("450");
    expect(img.getAttribute("height")).toBe("300");
    expect(img.getAttribute("alt")).toBe("Diagram");
    expect(dom.style.width).toBe("450px");
    expect(dom.style.aspectRatio).toBe("450 / 300");
  });

  it("renders resize handle in live mode for images and updates existing DOM via updateDOM", () => {
    const { view } = mockView();
    const widgetA = new EmbedMediaWidget("asset.png", "asset.png", 0, 10, true, {
      width: 300,
    });
    const dom = widgetA.toDOM(view);
    expect(dom.querySelector(".cm-embed-resize-handle")).not.toBeNull();

    const widgetB = new EmbedMediaWidget("asset.png", "asset.png", 0, 10, true, {
      width: 500,
      alt: "Updated Alt",
    });
    const updated = widgetB.updateDOM(dom, view);
    expect(updated).toBe(true);
    const img = dom.querySelector("img")!;
    expect(img.getAttribute("width")).toBe("500");
    expect(img.getAttribute("alt")).toBe("Updated Alt");
    expect(dom.style.width).toBe("500px");
  });
});

/**
 * Root-cause regression: a multi-line block widget (DQL fenced code block)
 * must be emitted as a CM *block* decoration (block: true) so it is drawn
 * between lines in its own block slot. With block: false the container's
 * block-level <div> is placed inline over a multi-line range and its height
 * overflows into — overlapping — the line below.
 */
describe("DQL block widget uses a block: true decoration (no overlap)", () => {
  function dqlState(): EditorState {
    const doc = '```dql\nTABLE FROM "docs"\n```\n\nBelow text';
    const extensions: Extension[] = [
      markdown({
        base: markdownLanguage,
        extensions: basaltMarkdownExtensions,
      }),
      livePreviewPlugin,
      blockWidgetSpecsFacet.of(dqlBlockSpec),
      blockHostFacet.of({ runQuery: async () => TABLE_RESULT }),
    ];
    // Place the caret after the block so live preview renders it (cursor not
    // inside the fenced code), which is the state where the overlap occurs.
    return EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions,
    });
  }

  it("emits the DQL replacement as a block: true decoration", () => {
    const state = dqlState();
    const build = buildPreviewState(state, false);

    let foundDql = false;
    build.decorations.between(0, state.doc.length, (_f, _t, value) => {
      const spec = value.spec as
        | { block?: boolean; widget?: { descriptor?: { specId?: string } } }
        | undefined;
      if (spec?.widget?.descriptor?.specId === "dql") {
        foundDql = true;
        expect(spec.block).toBe(true);
      }
    });
    expect(foundDql).toBe(true);
  });
});

describe("capability-less surfaces", () => {
  it("registers both query widgets when no runner is injected", () => {
    // ADR-098 §4: an omitted capability must yield the idle presentation, not
    // a raw fence. Conditional registration is the regression this guards.
    const state = EditorState.create({
      extensions: [commonBlockWidgetExtensions({})],
    });
    const ids = state.facet(blockWidgetSpecsFacet).map((spec) => spec.id);
    expect(ids).toContain("dql");
    expect(ids).toContain("tasks");
  });
});

