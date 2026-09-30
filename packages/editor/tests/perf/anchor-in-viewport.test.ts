import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensionGroups } from "../../src/editor-groups";
import { runDeleteBenchmark, runTypingBenchmark } from "../../src/perf/benchmark";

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

function makeView(): EditorView {
  const g = createEditorExtensionGroups(makeConfig());
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  return new EditorView({
    state: EditorState.create({
      doc: "",
      extensions: [
        ...g.base,
        ...g.syntax,
        ...g.input,
        ...g.livePreview,
        ...g.suggestions,
        ...g.links,
        ...g.blockWidgets,
      ],
    }),
    parent,
  });
}

/**
 * CodeMirror only materializes DOM for the viewport, so a keystroke off
 * screen dispatches without touching a rendered line: no decoration pass, no
 * live-preview widget, no style write. Every benchmark loop anchors 40% into
 * the document, which is off screen for any tier past a few KB. The failure
 * is silent and INVERTED — the further past the fold the anchor sits, the less
 * of the pipeline runs, so 100 KB measured 1.4 ms mean against 10 KB's 6.9 ms
 * and the p95 <= 2 ms gate was "passed" against unrendered text.
 *
 * These assert the anchor is put on screen, which is deterministic. The
 * resulting per-keystroke cost is deliberately NOT asserted here: a timing
 * assertion in a unit test flakes under suite contention (see
 * docs/conventions/testing.md). Real numbers come from
 * `dev:editor-benchmark` — see docs/performance-baseline.md, "Typing
 * benchmark correction".
 */
describe("benchmark anchors its keystrokes on rendered text", () => {
  it("scrolls the typing anchor into the document before measuring", () => {
    // 40% of a 100KB doc is ~27,000px down a 69,000px document: far past any
    // fold. Dispatching a selection there does not move the scroll, which is
    // exactly how the anchor ended up off screen.
    const view = makeView();
    const scrollAtKeystroke: number[] = [];
    const origDispatch = view.dispatch.bind(view);
    (view as any).dispatch = (...args: Parameters<EditorView["dispatch"]>) => {
      const tr = args[0] as unknown;
      if (tr && typeof tr === "object" && "changes" in tr && tr.changes) {
        const changes = (tr as { changes: unknown }).changes;
        const from = typeof changes === "object" && changes !== null && "from" in changes
          ? Number((changes as { from?: unknown }).from ?? 0)
          : Array.isArray(changes) && changes[0] && typeof changes[0] === "object" && "from" in changes[0]
            ? Number(changes[0].from ?? 0)
            : 0;
        if (from > 0) {
          scrollAtKeystroke.push(view.scrollDOM.scrollTop);
        }
      }
      return (origDispatch as (...a: unknown[]) => void)(...args);
    };

    runTypingBenchmark(view, { sizes: [100 * 1024], keystrokes: 20, warmup: 5 });

    expect(scrollAtKeystroke.length).toBeGreaterThan(0);
    expect(scrollAtKeystroke[0]).toBeGreaterThan(1000);
    view.destroy();
  }, 60_000);

  it("scrolls the delete anchor into the document before measuring", () => {
    const view = makeView();
    const scrollAtKeystroke: number[] = [];
    const origDispatch = view.dispatch.bind(view);
    (view as any).dispatch = (...args: Parameters<EditorView["dispatch"]>) => {
      const tr = args[0] as unknown;
      if (tr && typeof tr === "object" && "changes" in tr && tr.changes) {
        const changes = (tr as { changes: unknown }).changes;
        const from = typeof changes === "object" && changes !== null && "from" in changes
          ? Number((changes as { from?: unknown }).from ?? 0)
          : Array.isArray(changes) && changes[0] && typeof changes[0] === "object" && "from" in changes[0]
            ? Number(changes[0].from ?? 0)
            : 0;
        if (from > 0) {
          scrollAtKeystroke.push(view.scrollDOM.scrollTop);
        }
      }
      return (origDispatch as (...a: unknown[]) => void)(...args);
    };

    runDeleteBenchmark(view, { sizes: [100 * 1024], keystrokes: 20, warmup: 5 });

    expect(scrollAtKeystroke.length).toBeGreaterThan(0);
    expect(scrollAtKeystroke[0]).toBeGreaterThan(1000);
    view.destroy();
  }, 60_000);
});
