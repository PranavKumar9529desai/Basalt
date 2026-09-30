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
 * Record `scrollDOM.scrollTop` for every keystroke dispatch (a `changes`
 * transaction with a positive `from`) and forward to the real dispatch, so
 * both benchmark tests can assert the anchor was scrolled on screen.
 */
function recordScrollAtKeystroke(view: EditorView): number[] {
  const scrollAtKeystroke: number[] = [];
  const origDispatch = view.dispatch.bind(view);
  (view as any).dispatch = (...args: Parameters<EditorView["dispatch"]>) => {
    const tr: unknown = args[0];
    if (tr && typeof tr === "object" && "changes" in tr) {
      const changes: unknown = tr.changes;
      let from = 0;
      if (changes && typeof changes === "object" && "from" in changes) {
        const raw: unknown = changes.from;
        if (typeof raw === "number") from = raw;
      } else if (Array.isArray(changes)) {
        const first: unknown = changes[0];
        if (first && typeof first === "object" && "from" in first) {
          const raw: unknown = first.from;
          if (typeof raw === "number") from = raw;
        }
      }
      if (from > 0) {
        scrollAtKeystroke.push(view.scrollDOM.scrollTop);
      }
    }
    return origDispatch(...args);
  };
  return scrollAtKeystroke;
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
    const scrollAtKeystroke = recordScrollAtKeystroke(view);

    runTypingBenchmark(view, { sizes: [100 * 1024], keystrokes: 20, warmup: 5 });

    expect(scrollAtKeystroke.length).toBeGreaterThan(0);
    expect(scrollAtKeystroke[0]).toBeGreaterThan(1000);
    view.destroy();
  }, 60_000);

  it("scrolls the delete anchor into the document before measuring", () => {
    const view = makeView();
    const scrollAtKeystroke = recordScrollAtKeystroke(view);

    runDeleteBenchmark(view, { sizes: [100 * 1024], keystrokes: 20, warmup: 5 });

    expect(scrollAtKeystroke.length).toBeGreaterThan(0);
    expect(scrollAtKeystroke[0]).toBeGreaterThan(1000);
    view.destroy();
  }, 60_000);
});
