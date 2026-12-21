/**
 * Cached preview decorations: the observable contract of the one module that
 * owns inline and block decoration sets across edits. Every assertion reads a
 * real `EditorView` — decoration ranges, DOM, widget reuse and placeholders —
 * not the cache's wiring or elapsed time.
 */
import { describe, expect, it } from "vitest";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import {
  inlineDecorations,
  livePreviewField,
  livePreviewPlugin,
  previewBuildModeFacet,
  rebuildPreview,
  setPreviewFocus,
  setPreviewWindow,
} from "../../src/preview/live-preview";
import { commonBlockWidgetExtensions } from "../../src/editor-groups";
import { renderModeFacet } from "../../src/preview/render-mode";
import { inspectPreview } from "../../src/preview/inspect";
import { buildPreviewWindow } from "../../src/preview/collector";
import { unparsedPlaceholder } from "../../src/preview/unparsed-placeholder";
import { setComposing } from "../../src/preview/composition";
import { setPointerHold } from "../../src/preview/pointer-hold";
import { createEditorState } from "../_helpers/parse-markdown";
import { rebuildStats, resetRebuildStats } from "../../src/perf/rebuild-stats";

const widgets = commonBlockWidgetExtensions({
  runQuery: async () => ({ columns: [], rows: [] }) as never,
  onOpenLink: () => {},
  runTasksQuery: async () => ({ rows: [] }) as never,
});

/** Build decorations from a complete tree, not the 20 ms prefix CM6 produced
 *  at state creation; otherwise table/widget DOM assertions flake under load. */
function forceCompleteParse(view: EditorView): void {
  ensureSyntaxTree(view.state, view.state.doc.length, 10_000);
  view.dispatch({ effects: rebuildPreview.of(null) });
}

function mount(doc: string, extra: Extension[] = []): EditorView {
  const state = createEditorState(doc, {
    extensions: [livePreviewPlugin, ...widgets, ...extra],
  });
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({ state, parent });
  forceCompleteParse(view);
  view.dispatch({
    effects: setPreviewWindow.of({
      window: { from: 0, to: doc.length },
      coverage: { from: 0, to: doc.length },
      mode: "window",
    }),
  });
  return view;
}

interface DecoRange {
  from: number;
  to: number;
  cls: string;
}

function collectMarks(
  set: { between(
    from: number,
    to: number,
    cb: (from: number, to: number, deco: { spec: { class?: unknown } }) => void,
  ): void },
  docLength: number,
): DecoRange[] {
  const out: DecoRange[] = [];
  set.between(0, docLength, (from, to, deco) => {
    if (from < to && typeof deco.spec.class === "string") {
      out.push({ from, to, cls: deco.spec.class });
    }
  });
  return out.sort((a, b) => a.from - b.from || a.to - b.to);
}

/** Marks owned by the cached field — stable regardless of the jsdom viewport. */
function cachedMarks(view: EditorView): DecoRange[] {
  return collectMarks(
    view.state.field(livePreviewField).inlineDecorations,
    view.state.doc.length,
  );
}

/** Marks projected by the ViewPlugin over the current visible ranges. */
function projectedMarks(view: EditorView): DecoRange[] {
  return collectMarks(
    view.plugin(inlineDecorations)!.decorations,
    view.state.doc.length,
  );
}

function atomicCovers(view: EditorView, from: number, to: number): boolean {
  let found = false;
  view.state.field(livePreviewField).atomicRanges.between(from, to, (f, t) => {
    if (f <= from && t >= to) found = true;
  });
  return found;
}

function unmount(view: EditorView): void {
  const parent = view.dom.parentElement;
  view.destroy();
  parent?.remove();
}

describe("cached preview decorations", () => {
  it("maps the block field through an ordinary prose edit while the inline tier re-walks", () => {
    const doc = "# Heading\n\nplain **bold**\n\n| A | B |\n|---|---|\n| 1 | 2 |\n";
    const view = mount(doc);
    try {
      const boldFrom = doc.indexOf("**bold**");
      const insertAt = doc.indexOf("plain") + 2;
      const before = cachedMarks(view);
      expect(before).toContainEqual({
        from: boldFrom,
        to: boldFrom + 8,
        cls: "cm-live-strong",
      });
      const tableBefore = view.dom.querySelector(".cm-table-block");
      expect(tableBefore).not.toBeNull();
      const blockCount = view.state.field(livePreviewField).blockDecorations.size;

      resetRebuildStats();
      view.dispatch({
        changes: { from: insertAt, insert: "x" },
        selection: { anchor: insertAt + 1 },
      });

      // The block tier maps (its window, widgets and atomics are unchanged)…
      expect(view.state.field(livePreviewField).blockDecorations.size).toBe(
        blockCount,
      );
      expect(view.dom.querySelector(".cm-table-block")).toBe(tableBefore);
      // …while the inline tier owns selection reveal and re-walks the
      // viewport instead of mirroring the field.
      expect(rebuildStats.builds).toBeGreaterThan(0);
      expect(projectedMarks(view)).toContainEqual({
        from: boldFrom + 1,
        to: boldFrom + 9,
        cls: "cm-live-strong",
      });
    } finally {
      unmount(view);
    }
  });

  it("reuses unchanged block widget DOM across an explicit rebuild", () => {
    const doc = "prose\n\n| A | B |\n|---|---|\n| 1 | 2 |\n";
    const view = mount(doc);
    try {
      const table = view.dom.querySelector(".cm-table-block");
      expect(table).not.toBeNull();
      view.dispatch({ effects: rebuildPreview.of(null) });
      expect(view.dom.querySelector(".cm-table-block")).toBe(table);
    } finally {
      unmount(view);
    }
  });

  it("keeps the block field's set stable across plain-prose caret motion", () => {
    const view = mount("one plain line\nanother plain line\na third one");
    try {
      const block = view.state.field(livePreviewField).blockDecorations;
      view.dispatch({ selection: { anchor: 18 } });
      expect(view.state.field(livePreviewField).blockDecorations).toBe(block);
      view.dispatch({ selection: { anchor: 32 } });
      expect(view.state.field(livePreviewField).blockDecorations).toBe(block);
    } finally {
      unmount(view);
    }
  });

  it("mounts the beside-source wikilink when the caret enters the link", () => {
    const doc = "see [[Note|Alias]] tail";
    const view = mount(doc);
    try {
      view.dispatch({ effects: setPreviewFocus.of(true) });
      view.dispatch({ selection: { anchor: 0 } });
      const outside = inspectPreview(
        view.state,
        view.state.field(livePreviewField),
        {
          domFocus: true,
          inline: view.plugin(inlineDecorations)!.decorations,
        },
      );
      expect(outside.counts.concealed).toBeGreaterThan(0);

      const blockBefore = view.state.field(livePreviewField).blockDecorations;
      view.dispatch({ selection: { anchor: 8 } });
      const inside = inspectPreview(
        view.state,
        view.state.field(livePreviewField),
        {
          domFocus: true,
          inline: view.plugin(inlineDecorations)!.decorations,
        },
      );
      expect(inside.counts.concealed).toBe(0);
      // Entering the link is a block reveal boundary: the beside-source copy
      // is a block widget, so the block set rebuilds instead of mapping.
      expect(view.state.field(livePreviewField).blockDecorations).not.toBe(
        blockBefore,
      );
      expect(
        view.dom.querySelector(".cm-beside-source-wikilink"),
      ).not.toBeNull();

      // A mounted caller can hand over the view itself: the report then
      // follows the rendered tiers instead of the cached build.
      const viaView = inspectPreview(
        view.state,
        view.state.field(livePreviewField),
        { domFocus: true, view },
      );
      expect(viaView.counts.concealed).toBe(inside.counts.concealed);
      expect(viaView.focus.dom).toBe(view.hasFocus);
    } finally {
      unmount(view);
    }
  });

  it("rebuilds an edited block widget's content and fixes its atomic span", () => {
    const doc = "prose\n\n| A | B |\n|---|---|\n| 1 | 2 |\n";
    const view = mount(doc);
    try {
      const cell = doc.indexOf("| 1 | 2 |") + 2;
      const table = view.dom.querySelector(".cm-table-block");
      expect(table?.textContent).toContain("1");
      const tableFrom = doc.indexOf("| A | B |");
      const tableTo = doc.indexOf("| 1 | 2 |") + "| 1 | 2 |".length;
      expect(atomicCovers(view, tableFrom, tableTo)).toBe(true);

      resetRebuildStats();
      view.dispatch({
        changes: { from: cell, to: cell + 1, insert: "9" },
        selection: { anchor: cell + 1 },
      });

      expect(rebuildStats.builds).toBeGreaterThan(0);
      const rendered = view.dom.querySelector(".cm-table-block");
      expect(rendered).not.toBeNull();
      expect(rendered!.textContent).toContain("9");
      expect(rendered!.textContent).not.toContain("1");

      resetRebuildStats();
      view.dispatch({
        changes: { from: cell + 1, insert: "!" },
        selection: { anchor: cell + 2 },
      });
      expect(rebuildStats.builds).toBeGreaterThan(0);
      expect(view.dom.querySelector(".cm-table-block")!.textContent).toContain(
        "9!",
      );
      expect(atomicCovers(view, tableFrom, tableTo + 1)).toBe(true);
    } finally {
      unmount(view);
    }
  });

  it("projects inline decorations only inside disjoint visible ranges", () => {
    const doc = "**first**\n\nplain **hidden** middle\n\n**last**\n";
    const view = mount(doc);
    try {
      const segments = [
        { from: 0, to: doc.indexOf("plain") },
        { from: doc.indexOf("**last**"), to: doc.length },
      ];
      Object.defineProperty(view, "visibleRanges", {
        configurable: true,
        get: () => segments,
      });
      view.dispatch({ effects: rebuildPreview.of(null) });

      const ranges = projectedMarks(view);
      expect(ranges.length).toBeGreaterThan(0);
      for (const { from, to } of ranges) {
        expect(
          segments.some((segment) => from >= segment.from && to <= segment.to),
          `${from}-${to} across ${JSON.stringify(segments)}`,
        ).toBe(true);
      }
      const strong = ranges.filter((r) => r.cls === "cm-live-strong");
      expect(
        strong.some((r) => segments[0].from <= r.from && r.to <= segments[0].to),
      ).toBe(true);
      expect(
        strong.some((r) => {
          const last = segments[segments.length - 1];
          return last.from <= r.from && r.to <= last.to;
        }),
      ).toBe(true);
    } finally {
      unmount(view);
    }
  });

  it("maps through composition and pointer hold, then rebuilds on release", () => {
    const doc = "plain **bold** prose\n\n| A | B |\n|---|---|\n| 1 | 2 |\n";
    const view = mount(doc);
    try {
      const tableBefore = view.dom.querySelector(".cm-table-block");
      for (const gate of [setComposing, setPointerHold]) {
        const insertAt = doc.indexOf("plain") + 2;
        view.dispatch({ effects: gate.of(true) });
        resetRebuildStats();
        view.dispatch({
          changes: { from: insertAt, insert: "x" },
          selection: { anchor: insertAt + 1 },
        });
        expect(rebuildStats.builds).toBe(0);
        expect(view.dom.querySelector(".cm-table-block")).toBe(tableBefore);
        view.dispatch({ effects: gate.of(false) });
        expect(rebuildStats.builds).toBeGreaterThan(0);
      }
    } finally {
      unmount(view);
    }
  });

  it("keeps the closing fence decorated when a rebuild beats the window refresh", () => {
    const doc = "```js\nconst x = 1;\n```";
    const bodyEnd = doc.indexOf("const x = 1;") + "const x = 1;".length;
    const window = { from: 0, to: bodyEnd + 1 };
    const view = mount(doc);
    try {
      view.dispatch({
        effects: setPreviewWindow.of({
          window,
          coverage: window,
          mode: "window",
        }),
      });
      view.dispatch({
        changes: { from: bodyEnd - 1, insert: "x" },
        selection: { anchor: bodyEnd },
        effects: rebuildPreview.of(null),
      });

      const lines = view.dom.querySelectorAll(".cm-line");
      expect(lines[1].classList.contains("cm-live-code-end")).toBe(false);
      expect(lines[2].classList.contains("cm-live-code-end")).toBe(true);
      expect(view.state.field(livePreviewField).window).toEqual({
        from: 0,
        to: bodyEnd + 2,
      });
    } finally {
      unmount(view);
    }
  });

  it("maps the window through interaction gates before the release rebuild", () => {
    const doc = "```js\nconst x = 1;\n```";
    const bodyEnd = doc.indexOf("const x = 1;") + "const x = 1;".length;

    for (const gate of [setComposing, setPointerHold]) {
      const view = mount(doc);
      try {
        view.dispatch({
          effects: setPreviewWindow.of({
            window: { from: 0, to: bodyEnd + 1 },
            coverage: { from: 0, to: bodyEnd + 1 },
            mode: "window",
          }),
        });
        view.dispatch({ effects: gate.of(true) });
        view.dispatch({
          changes: { from: bodyEnd - 1, insert: "x" },
          selection: { anchor: bodyEnd },
        });

        expect(view.state.field(livePreviewField).window).toEqual({
          from: 0,
          to: bodyEnd + 2,
        });
        view.dispatch({ effects: gate.of(false) });
        expect(
          view.dom.querySelectorAll(".cm-line")[2].classList.contains(
            "cm-live-code-end",
          ),
        ).toBe(true);
      } finally {
        unmount(view);
      }
    }
  });

  it("reserves a fixed-height placeholder only for an unparsed reading window", () => {
    const doc = Array.from({ length: 800 }, (_, i) => `## S ${i}\n\ntext ${i}`).join(
      "\n\n",
    );
    const reading = createEditorState(doc, {
      extensions: [renderModeFacet.of("reading"), livePreviewPlugin, ...widgets],
    });
    const live = createEditorState(doc, {
      extensions: [livePreviewPlugin, ...widgets],
    });
    const placeholderIn = (state: typeof reading): boolean => {
      let found = false;
      buildPreviewWindow(state, { from: 0, to: doc.length }, { budgetMs: 0 })
        .blockDecorations.between(0, doc.length, (_f, _t, deco) => {
          const widget = deco.spec.widget;
          if (
            typeof widget === "object" &&
            widget !== null &&
            widget.constructor.name === "UnparsedPlaceholderWidget"
          ) {
            found = true;
          }
        });
      return found;
    };
    expect(placeholderIn(reading)).toBe(true);
    expect(placeholderIn(live)).toBe(false);
    expect(unparsedPlaceholder(3).eq(unparsedPlaceholder(3))).toBe(true);
    expect(unparsedPlaceholder(3).eq(unparsedPlaceholder(4))).toBe(false);
  });

  it("keeps source mode bare and document mode unwindowed", () => {
    const doc = "# Heading\n\nplain **bold**\n\n| A | B |\n|---|---|\n| 1 | 2 |\n";
    const source = mount(doc, [renderModeFacet.of("source")]);
    try {
      expect(cachedMarks(source)).toEqual([]);
      expect(source.state.field(livePreviewField).blockDecorations.size).toBe(0);
      expect(source.dom.textContent).toContain("# Heading");
    } finally {
      unmount(source);
    }
    const documentView = mount(doc, [previewBuildModeFacet.of("document")]);
    try {
      const field = documentView.state.field(livePreviewField);
      expect(field.window).toEqual({ from: 0, to: doc.length });
      expect(field.blockDecorations.size).toBeGreaterThan(0);
    } finally {
      unmount(documentView);
    }
  });

  it("invalidates block reveal on a document change that also moves the caret out", () => {
    const doc = "$$\nx^2\n$$\n\ntail";
    const view = mount(doc);
    try {
      view.dispatch({ effects: setPreviewFocus.of(true) });
      view.dispatch({ selection: { anchor: 2 } });
      // Caret inside the math block reveals the raw source.
      expect(
        view.dom.querySelector('.cm-math-block:not([aria-hidden="true"])'),
      ).toBeNull();

      const tail = doc.indexOf("tail");
      view.dispatch({
        changes: { from: tail, insert: "x" },
        selection: { anchor: tail + 1 },
      });

      // The edit itself sits in plain prose; only the selection crossing the
      // math reveal boundary can invalidate the block set.
      expect(
        view.dom.querySelector('.cm-math-block:not([aria-hidden="true"])'),
      ).not.toBeNull();
    } finally {
      unmount(view);
    }
  });

  it("rebuilds when a block attribute changes under an unchanged node stack", () => {
    const doc = "> [!note] Title\n> body\n\ntail";
    const view = mount(doc);
    try {
      view.dispatch({ selection: { anchor: doc.indexOf("tail") } });
      expect(view.dom.querySelector(".cm-callout-note")).not.toBeNull();

      const type = doc.indexOf("note");
      view.dispatch({
        changes: { from: type, to: type + 4, insert: "warning" },
      });

      expect(view.dom.querySelector(".cm-callout-note")).toBeNull();
      expect(view.dom.querySelector(".cm-callout-warning")).not.toBeNull();
    } finally {
      unmount(view);
    }
  });

  it("keeps the block tier's atoms disjoint from the inline tier's", () => {
    const doc = "| A | B |\n|---|---|\n| 1 | 2 |\n\ntail";
    const view = mount(doc);
    try {
      view.dispatch({ selection: { anchor: doc.length } });
      const field = view.state.field(livePreviewField);
      const blockKeys = new Set<string>();
      field.blockAtomicRanges.between(0, doc.length, (from, to) => {
        blockKeys.add(`${from}:${to}`);
      });
      expect(blockKeys.size).toBeGreaterThan(0);
      // The table widget's span is a block atom.
      expect(
        [...blockKeys].some((key) => {
          const [from, to] = key.split(":").map(Number);
          return from === 0 && to >= doc.indexOf("| 1 | 2 |");
        }),
      ).toBe(true);

      const inlineKeys = new Set<string>();
      view
        .plugin(inlineDecorations)!
        .atomicRanges.between(0, doc.length, (from, to) => {
          inlineKeys.add(`${from}:${to}`);
        });
      for (const key of inlineKeys) expect(blockKeys.has(key)).toBe(false);

      // The full atomic set stays available to inspection consumers.
      const allKeys = new Set<string>();
      field.atomicRanges.between(0, doc.length, (from, to) => {
        allKeys.add(`${from}:${to}`);
      });
      for (const key of blockKeys) expect(allKeys.has(key)).toBe(true);
    } finally {
      unmount(view);
    }
  });
});
