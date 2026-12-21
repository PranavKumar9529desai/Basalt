/**
 * Deferred parse readiness (ticket #161). Every assertion reads observable
 * behavior through a real `EditorView`: decoration ranges, widget DOM, fixed
 * placeholder height, and whether a rebuild happened. No elapsed time, no
 * private cache wiring, no spies on the engine's internals.
 */
import { describe, expect, it } from "vitest";
import { forceParsing, syntaxTree } from "@codemirror/language";
import { EditorView, type WidgetType } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import {
  livePreviewField,
  livePreviewPlugin,
  setPreviewWindow,
} from "../../src/preview/live-preview";
import { renderModeFacet } from "../../src/preview/render-mode";
import { commonBlockWidgetExtensions } from "../../src/editor-groups";
import { createEditorState } from "../_helpers/parse-markdown";
import { rebuildStats, resetRebuildStats } from "../../src/perf/rebuild-stats";

const widgets = commonBlockWidgetExtensions({
  runQuery: async () => ({ columns: [], rows: [] }) as never,
  onOpenLink: () => {},
  runTasksQuery: async () => ({ rows: [] }) as never,
});

const WINDOW_END = 6000;

/** The first incremental parse stops near 3 KB; the far table sits ~4 KB in. */
function bigDoc(): string {
  const parts: string[] = ["| A | B |\n|---|---|\n| 1 | 2 |\n\n"];
  for (let i = 0; i < 900; i++) {
    parts.push(`## Section ${i}\n\nword word word word word word\n\n`);
    if (i === 85) parts.push("| X | Y |\n|---|---|\n| 8 | 9 |\n\n");
  }
  return parts.join("\n");
}

function mount(extra: Extension[] = []): EditorView {
  const doc = bigDoc();
  const state = createEditorState(doc, {
    extensions: [
      renderModeFacet.of("reading"),
      livePreviewPlugin,
      ...widgets,
      ...extra,
    ],
  });
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({ state, parent });
  view.dispatch({
    effects: setPreviewWindow.of({
      window: { from: 0, to: WINDOW_END },
      coverage: { from: 0, to: WINDOW_END },
      mode: "window",
    }),
  });
  return view;
}

interface Placeholder {
  from: number;
  to: number;
  widget: WidgetType;
}

function placeholder(view: EditorView): Placeholder | undefined {
  let found: Placeholder | undefined;
  view.state.field(livePreviewField).blockDecorations.between(
    0,
    view.state.doc.length,
    (from, to, deco) => {
      const widget = deco.spec.widget as WidgetType | undefined;
      if (widget?.constructor.name === "UnparsedPlaceholderWidget") {
        found = { from, to, widget };
      }
    },
  );
  return found;
}

function hasTableWidget(view: EditorView, from: number, to: number): boolean {
  let found = false;
  view.state.field(livePreviewField).blockDecorations.between(from, to, (_f, _t, deco) => {
    const widget = deco.spec.widget as WidgetType | undefined;
    if (!widget) return;
    const dom = widget.toDOM(view);
    // `toDOM` returns the kernel's measured frame; the table is its content.
    if (dom.querySelector?.(".cm-table-block")) found = true;
  });
  return found;
}

function unmount(view: EditorView): void {
  const parent = view.dom.parentElement;
  view.destroy();
  parent?.remove();
}

describe("deferred parse readiness", () => {
  it("reserves a fixed-height placeholder past the parsed frontier", () => {
    const view = mount();
    try {
      expect(syntaxTree(view.state).length).toBeLessThan(WINDOW_END);
      expect(view.state.field(livePreviewField).complete).toBe(false);

      const pending = placeholder(view);
      expect(pending).toBeDefined();
      expect(pending!.from).toBeGreaterThan(0);
      expect(pending!.to).toBeGreaterThanOrEqual(WINDOW_END - 1);

      const dom = pending!.widget.toDOM(view);
      expect(dom.classList.contains("cm-unparsed-placeholder")).toBe(true);
      expect(dom.classList.contains("is-loading")).toBe(true);
      expect(dom.getAttribute("aria-hidden")).toBe("true");
      expect(dom.style.height).toMatch(/^\d+px$/);
      // The replace range hides the unparsed markdown instead of flashing it.
      expect(pending!.to - pending!.from).toBeGreaterThan(1000);
    } finally {
      unmount(view);
    }
  });

  it("edits a widget on the keystroke path without force-parsing the frontier", () => {
    const view = mount();
    try {
      const doc = view.state.doc.toString();
      const cell = doc.indexOf("| 1 | 2 |") + 2;
      const tableBefore = view.dom.querySelector(".cm-table-block");
      expect(tableBefore?.textContent).toContain("1");

      resetRebuildStats();
      view.dispatch({
        changes: { from: cell, to: cell + 1, insert: "7" },
        selection: { anchor: cell + 1 },
      });

      expect(rebuildStats.builds).toBeGreaterThan(0);
      expect(view.dom.querySelector(".cm-table-block")?.textContent).toContain("7");
      // A rebuild driven by the edit reads the incremental tree, with no
      // forced parse out to the window end.
      expect(placeholder(view)).toBeDefined();
    } finally {
      unmount(view);
    }
  });

  it("resolves placeholders into widgets when the tree grows", () => {
    const view = mount();
    try {
      expect(placeholder(view)).toBeDefined();
      const nearTable = view.dom.querySelector(".cm-table-block");
      expect(hasTableWidget(view, 4000, WINDOW_END)).toBe(false);

      resetRebuildStats();
      forceParsing(view, WINDOW_END, 5000);

      expect(syntaxTree(view.state).length).toBeGreaterThanOrEqual(WINDOW_END);
      expect(placeholder(view)).toBeUndefined();
      expect(rebuildStats.builds).toBeGreaterThan(0);
      expect(hasTableWidget(view, 4000, WINDOW_END)).toBe(true);
      // The unchanged near widget keeps its DOM instance across the rebuild.
      expect(view.dom.querySelector(".cm-table-block")).toBe(nearTable);
    } finally {
      unmount(view);
    }
  });

  it("keeps decorations mapped without a parse trigger, then rebuilds on viewport growth", () => {
    const view = mount();
    try {
      const doc = view.state.doc.toString();
      const insertAt = doc.indexOf("word word") + 2;
      resetRebuildStats();
      view.dispatch({
        changes: { from: insertAt, insert: "x" },
        selection: { anchor: insertAt + 1 },
      });
      // The block tier maps: its window (with overscan) is still unparsed…
      expect(placeholder(view)).toBeDefined();
      // …while the inline tier re-walks, because the tree already covers the
      // visible window it serves.
      expect(rebuildStats.builds).toBeGreaterThan(0);

      // No tree advance and no explicit re-parse signal: growing the viewport
      // is the guaranteed trigger that republishes the cached decorations.
      resetRebuildStats();
      view.dispatch({
        effects: setPreviewWindow.of({
          window: { from: 0, to: 9000 },
          coverage: { from: 0, to: 9000 },
          mode: "window",
        }),
      });
      expect(rebuildStats.builds).toBeGreaterThan(0);
      expect(view.state.field(livePreviewField).window).toEqual({
        from: 0,
        to: 9000,
      });
      expect(placeholder(view)).toBeDefined();
    } finally {
      unmount(view);
    }
  });
});
