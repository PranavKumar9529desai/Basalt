import { describe, expect, it } from "vitest";
import { EditorView } from "@codemirror/view";
import { StateField, type Extension } from "@codemirror/state";
import { createEditorExtensionGroups } from "../../src/editor-groups";
import { runIsolationBenchmark } from "../../src/perf/benchmark";

function makeView(): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  // Mimic the app controller: the view's parent state carries the FULL
  // extension stack (EditorController builds it exactly once, per its
  // docstring — "CM rethrows when a view's state was created with a
  // different extension set"). The isolation benchmark swaps stripped
  // subsets in via view.setState, which is exactly that forbidden shape.
  const full = (() => {
    const g = createEditorExtensionGroups(makeConfig());
    return [
      ...g.base,
      ...g.syntax,
      ...g.input,
      ...g.livePreview,
      ...g.suggestions,
      ...g.links,
      ...g.blockWidgets,
    ];
  })();
  return new EditorView({
    doc: [
      "---",
      "title: A note",
      "tags: [a, b]",
      "---",
      "",
      "# Heading with **bold** and #tags",
      "",
      "Some prose with [[wikilink]] and [[another|alias]].",
      "",
      "| col1 | col2 |",
      "| ---- | ---- |",
      "| a    | b    |",
      "",
      "- [ ] a task",
      "- [x] a done task",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "![embed.png](embed.png)",
      "",
    ].join("\n"),
    extensions: full,
    parent,
  });
}

function makeConfig() {
  return {
    onFetchLinks: () => Promise.resolve([]),
    onFetchTags: () => Promise.resolve([]),
    onOpenLink: () => {},
    parseFrontmatter: () => ({ entries: [], diagnostics: [], blockSpan: null }),
    runQuery: () => Promise.resolve({ rows: [], columns: [], total: 0 }),
    runTasksQuery: () => Promise.resolve({ rows: [], columns: [], total: 0 }),
    onToggleTask: () => {},
    onEditTask: () => {},
    resolveAsset: () => null,
  };
}

describe("isolation benchmark", () => {
  // Perf test: 8 variants x 1024-char doc x 20 keystrokes + warmup. A real
  // benchmark run, not a unit assertion — under full-suite memory pressure it
  // can exceed vitest's 15s default, so it gets an explicit ceiling.
  it("runs all variants without throwing (repro: silent failure)", () => {
    const view = makeView();
    const g = createEditorExtensionGroups(makeConfig());
    const full = [
      ...g.base,
      ...g.syntax,
      ...g.input,
      ...g.livePreview,
      ...g.suggestions,
      ...g.links,
      ...g.blockWidgets,
    ];
    const variants = [
      { name: "base", extensions: g.base },
      { name: "+syntax", extensions: [...g.base, ...g.syntax] },
      { name: "+input", extensions: [...g.base, ...g.input] },
      { name: "+live-preview", extensions: [...g.base, ...g.livePreview] },
      { name: "+suggestions", extensions: [...g.base, ...g.suggestions] },
      { name: "+links", extensions: [...g.base, ...g.links] },
      { name: "+block-widgets", extensions: [...g.base, ...g.blockWidgets] },
      { name: "full", extensions: full },
    ];

    expect(() =>
      runIsolationBenchmark(view, variants, {
        sizes: [1024],
        keystrokes: 20,
        warmup: 5,
      }),
    ).not.toThrow();
  }, 60_000);

  it("records a throwing variant as an error row and keeps measuring", () => {
    const view = makeView();
    const throwing: Extension[] = [
      StateField.define<number>({
        create: () => {
          throw new Error("boom from variant extension");
        },
        update: (v) => v,
      }),
    ];
    const results = runIsolationBenchmark(
      view,
      [
        { name: "throws", extensions: throwing },
        { name: "ok", extensions: [] },
      ],
      { sizes: [1024], keystrokes: 5, warmup: 1 },
    );

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      variant: "throws",
      error: expect.stringContaining("boom from variant extension"),
    });
    // The healthy variant still produced timing rows.
    expect(results[1]).toMatchObject({
      variant: "ok",
      p95Ms: expect.any(Number),
    });
    // The live view state survives the failed variant.
    expect(view.state.doc.toString()).toContain("# Heading");
  });
});
