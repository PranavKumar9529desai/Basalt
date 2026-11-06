/**
 * DQL widget layout regression — ADR fix: async query results change the
 * widget's DOM height after CodeMirror's initial measurement. If the widget
 * doesn't notify the editor, CM's cached height stays stale and content below
 * the DQL block overlaps the result.
 *
 * The fix calls `view.requestMeasure()` after the async result (or error)
 * replaces the loading placeholder, and after a lazy image loads (embed
 * widgets). This test pins that behavior by rendering the widget through a
 * real view facade.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { EditorState, type Extension } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import type { EditorView } from "@codemirror/view";
import {
  clearQueryCache,
  DqlResultWidget,
  runQueryFacet,
} from "../../src/block-widgets/dql-widget";
import type { QueryResult } from "../../src/block-widgets/query-types";
import { EmbedMediaWidget } from "../../src/input/embed-media";
import { livePreviewPlugin } from "../../src/preview/live-preview";
import { buildPreviewState } from "../../src/preview/collector";
import { blockWidgetSpecsFacet } from "../../src/block-widgets/registry";
import { dqlBlockSpec } from "../../src/block-widgets/dql-widget";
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

describe("DqlResultWidget layout notification", () => {
  beforeEach(() => clearQueryCache());
  afterEach(() => document.body.replaceChildren());

  it("calls requestMeasure after async result replaces the loading placeholder", async () => {
    const { view, requestMeasure } = mockView();
    const runQuery = vi.fn().mockResolvedValue(TABLE_RESULT);
    const widget = new DqlResultWidget(
      'TABLE FROM "docs"',
      runQuery,
      undefined,
    );

    const dom = widget.toDOM(view);
    // Real views attach the widget element synchronously; toDOM's async paint
    // guard requires that for the result to land on screen.
    document.body.appendChild(dom);

    // Starts as loading placeholder; the view must not be told to measure yet.
    expect(dom.innerHTML).toContain("cm-dql-loading");
    expect(requestMeasure).not.toHaveBeenCalled();

    await runQuery('TABLE FROM "docs"');

    // After the result lands the placeholder is replaced — and the editor must
    // re-measure so content below the block doesn't overlap.
    expect(dom.innerHTML).toContain("cm-dql-table");
    expect(dom.innerHTML).toContain("Note A");
    expect(requestMeasure).toHaveBeenCalled();
  });

  it("calls requestMeasure after an error replaces the loading placeholder", async () => {
    const { view, requestMeasure } = mockView();
    const runQuery = vi.fn().mockRejectedValue(new Error("boom"));
    const widget = new DqlResultWidget(
      'TABLE FROM "docs"',
      runQuery,
      undefined,
    );

    const dom = widget.toDOM(view);
    document.body.appendChild(dom);
    expect(dom.innerHTML).toContain("cm-dql-loading");

    await runQuery('TABLE FROM "docs"').catch(() => {});

    expect(dom.innerHTML).toContain("cm-dql-error");
    expect(requestMeasure).toHaveBeenCalled();
  });

  it("skips the stale paint + measurement when the widget was replaced mid-flight", async () => {
    const { view, requestMeasure } = mockView();
    let resolveQuery!: (r: QueryResult) => void;
    const runQuery = vi.fn(
      () => new Promise<QueryResult>((resolve) => (resolveQuery = resolve)),
    );
    const widget = new DqlResultWidget(
      'TABLE FROM "docs"',
      runQuery,
      undefined,
    );

    const dom = widget.toDOM(view);
    document.body.appendChild(dom);
    expect(dom.innerHTML).toContain("cm-dql-loading");

    // The user edited/closed the block (or the view died) while the query was
    // in flight — CM detaches the replaced widget's element.
    dom.remove();
    resolveQuery(TABLE_RESULT);
    // Flush the microtask queue so toDOM's .then handler runs.
    for (let i = 0; i < 5; i++) await Promise.resolve();

    // No stale paint into a detached node, no measurement against dead layout.
    expect(dom.innerHTML).toContain("cm-dql-loading");
    expect(requestMeasure).not.toHaveBeenCalled();
  });

  it("renders code toggle button in live mode but omits it in reading mode", () => {
    const { view } = mockView();
    const liveWidget = new DqlResultWidget(
      'TABLE FROM "docs"',
      undefined,
      undefined,
      0,
      20,
      true,
    );
    const liveDom = liveWidget.toDOM(view);
    expect(liveDom.querySelector(".cm-code-btn-toggle")).not.toBeNull();

    const readingWidget = new DqlResultWidget(
      'TABLE FROM "docs"',
      undefined,
      undefined,
      0,
      20,
      false,
    );
    const readingDom = readingWidget.toDOM(view);
    expect(readingDom.querySelector(".cm-code-btn-toggle")).toBeNull();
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
    const dqlA = new DqlResultWidget('TABLE FROM "docs"', undefined, undefined, 10, 35, true);
    const dqlB = new DqlResultWidget('TABLE FROM "docs"', undefined, undefined, 15, 40, true);
    expect(dqlA.eq(dqlB)).toBe(true);
    expect(dqlA.from).toBe(15);
    expect(dqlA.to).toBe(40);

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
    const extensions: Extension[] = [
      markdown({
        base: markdownLanguage,
        extensions: basaltMarkdownExtensions,
      }),
      livePreviewPlugin,
      blockWidgetSpecsFacet.of(dqlBlockSpec),
      runQueryFacet.of(async () => TABLE_RESULT),
    ];
    // Place the caret after the block so live preview renders it (cursor not
    // inside the fenced code), which is the state where the overlap occurs.
    return EditorState.create({
      doc: '```dql\nTABLE FROM "docs"\n```\n\nBelow text',
      selection: {
        anchor: '```dql\nTABLE FROM "docs"\n```\n\nBelow text'.length,
      },
      extensions,
    });
  }

  it("emits the DQL replacement as a block: true decoration", () => {
    const state = dqlState();
    const build = buildPreviewState(state, false);

    let foundDql = false;
    build.decorations.between(0, state.doc.length, (_f, _t, value) => {
      if ("widget" in value && value.widget instanceof DqlResultWidget) {
        foundDql = true;
        expect(value.spec.block).toBe(true);
      }
    });
    expect(foundDql).toBe(true);
  });

  it("ignores editor events inside the widget so clicks never move the caret into the raw block", () => {
    const widget = new DqlResultWidget(
      "TABLE FROM /",
      async () => TABLE_RESULT,
      undefined,
    );
    expect(
      widget.ignoreEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
      ),
    ).toBe(true);
    expect(widget.ignoreEvent(new Event("pointerdown"))).toBe(true);
  });
});
