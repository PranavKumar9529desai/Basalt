/**
 * Tier 1 (InlineRevealPlugin) at the mounted `EditorView` seam.
 *
 * Every assertion reads the decorations and atomic ranges the view actually
 * renders: the inline `ViewPlugin` for marks, line classes and delimiter
 * hides, and the block `StateField` for widget replaces. No cache wiring, no
 * projected field values.
 */
import { describe, expect, it, vi } from "vitest";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, type DecorationSet } from "@codemirror/view";
import { forceParsing, syntaxTree } from "@codemirror/language";
import { createEditorExtensions } from "../../src/editor";
import {
  inlineDecorations,
  livePreviewField,
  rebuildPreview,
  setPreviewFocus,
  setPreviewWindow,
} from "../../src/preview/live-preview";
import { setComposing } from "../../src/preview/composition";
import { rebuildStats, resetRebuildStats } from "../../src/perf/rebuild-stats";
import {
  ensureCompleteParse,
  forceCompleteParse,
} from "../_helpers/force-complete-parse";

const config = {
  onFetchLinks: async () => [],
  onFetchTags: async () => [],
  onOpenLink: () => {},
};

function mount(
  doc: string,
  selection = 0,
  opts: { complete?: boolean; extra?: Extension[] } = {},
): EditorView {
  const state = EditorState.create({
    doc,
    selection: { anchor: selection },
    extensions: [...createEditorExtensions(config), ...(opts.extra ?? [])],
  });
  if (opts.complete !== false) ensureCompleteParse(state);
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({ state, parent });
  if (opts.complete !== false) forceCompleteParse(view);
  return view;
}

function unmount(view: EditorView): void {
  const parent = view.dom.parentElement;
  view.destroy();
  parent?.remove();
}

function focus(view: EditorView): void {
  view.dispatch({ effects: setPreviewFocus.of(true) });
}

function inline(view: EditorView) {
  return view.plugin(inlineDecorations)!;
}

/** Widget-less replaces: concealed source. */
function hides(set: DecorationSet, from: number, to: number): number {
  let count = 0;
  set.between(from, to, (_from, _to, deco) => {
    if (deco.spec.class === undefined && deco.spec.widget === undefined) {
      count += 1;
    }
  });
  return count;
}

function hidesInDoc(view: EditorView): number {
  return hides(inline(view).decorations, 0, view.state.doc.length);
}

function classes(set: DecorationSet, from: number, to: number): string[] {
  const out: string[] = [];
  set.between(from, to, (_from, _to, deco) => {
    if (typeof deco.spec.class === "string") out.push(deco.spec.class);
  });
  return out;
}

function spanKeys(set: DecorationSet): Set<string> {
  const keys = new Set<string>();
  set.between(0, 1e9, (from, to) => {
    keys.add(`${from}:${to}`);
  });
  return keys;
}

describe("InlineRevealPlugin", () => {
  it("owns inline marks and line classes while the block field owns widgets", () => {
    const view = mount("# Heading\n\nplain **bold** prose");
    try {
      const field = view.state.field(livePreviewField);
      field.blockDecorations.between(0, field.window.to, (_f, _t, deco) => {
        expect(deco.spec.widget).toBeDefined();
      });
      expect(inline(view).decorations.size).toBeGreaterThan(0);
      expect(
        classes(inline(view).decorations, 0, view.state.doc.line(1).to),
      ).toContain("cm-live-heading-1");
      expect(
        classes(
          inline(view).decorations,
          0,
          view.state.doc.length,
        ).some((cls) => cls.includes("cm-live-strong")),
      ).toBe(true);
    } finally {
      unmount(view);
    }
  });

  it("reveals a heading marker on an arrow-key move and conceals it again", () => {
    const view = mount("# Heading\n\nplain prose", 15);
    try {
      view.focus();
      expect(view.hasFocus).toBe(true);
      expect(hides(inline(view).decorations, 0, 2)).toBeGreaterThan(0);

      view.dispatch({ selection: { anchor: 0 } });
      expect(hides(inline(view).decorations, 0, 2)).toBe(0);
      expect(classes(inline(view).decorations, 0, 2)).toContain(
        "cm-live-block-mark",
      );

      view.dispatch({ selection: { anchor: 15 } });
      expect(hides(inline(view).decorations, 0, 2)).toBeGreaterThan(0);
    } finally {
      unmount(view);
    }
  });

  it("reveals bold delimiters entering the token and conceals them on exit", () => {
    const doc = "x **bold** y";
    const open = doc.indexOf("**");
    const close = doc.indexOf("**", open + 2);
    const view = mount(doc, 0);
    try {
      focus(view);
      expect(hides(inline(view).decorations, open, open + 2)).toBe(1);
      expect(hides(inline(view).decorations, close, close + 2)).toBe(1);

      view.dispatch({ selection: { anchor: open + 4 } });
      expect(hides(inline(view).decorations, open, open + 2)).toBe(0);
      expect(hides(inline(view).decorations, close, close + 2)).toBe(0);
      expect(classes(inline(view).decorations, open, open + 2)).toContain(
        "cm-live-inline-mark",
      );

      view.dispatch({ selection: { anchor: 0 } });
      expect(hides(inline(view).decorations, open, open + 2)).toBe(1);
    } finally {
      unmount(view);
    }
  });

  it("mounts the beside-source preview when the caret enters a wikilink", () => {
    const doc = "see [[Note|Alias]] tail";
    const view = mount(doc, 0);
    try {
      focus(view);
      expect(hidesInDoc(view)).toBeGreaterThan(0);
      const blockBefore = view.state.field(livePreviewField).blockDecorations;

      view.dispatch({ selection: { anchor: doc.indexOf("Note") } });

      expect(hidesInDoc(view)).toBe(0);
      // The beside-source copy is a block widget: the caret entering the link
      // span is a block reveal boundary, so the block set rebuilds and mounts
      // the rendered link below the line.
      expect(view.state.field(livePreviewField).blockDecorations).not.toBe(
        blockBefore,
      );
      expect(view.dom.querySelector(".cm-beside-source-wikilink")).not.toBeNull();
    } finally {
      unmount(view);
    }
  });

  it("updates reveal in the same frame as a document-changing move", () => {
    const doc = "**bold**\ntail";
    const view = mount(doc, 9);
    try {
      focus(view);
      expect(hides(inline(view).decorations, 6, 8)).toBe(1);

      // Backspace joins the lines and lands the caret on the closing
      // delimiter: the reveal follows in the same transaction.
      view.dispatch({
        changes: { from: 8, to: 9 },
        selection: { anchor: 8 },
      });

      expect(hides(inline(view).decorations, 6, 8)).toBe(0);
    } finally {
      unmount(view);
    }
  });

  it("rebuilds when an edit changes a highlight's color attribute", () => {
    const doc = "==🟡 note==\n\ntail";
    const view = mount(doc, doc.length);
    try {
      focus(view);
      const highlightClasses = (): string =>
        classes(inline(view).decorations, 0, 11).join(" ");
      expect(highlightClasses()).toContain("cm-live-highlight-yellow");

      view.dispatch({ changes: { from: 2, to: 4, insert: "🔴" } });

      expect(highlightClasses()).toContain("cm-live-highlight-red");
    } finally {
      unmount(view);
    }
  });

  it("rebuilds when a marker-only heading becomes a titled heading", () => {
    const doc = "#\n\ntail";
    const view = mount(doc, doc.length);
    try {
      focus(view);
      // A heading with no content keeps its marker visible wherever the
      // caret is.
      expect(hides(inline(view).decorations, 0, 1)).toBe(0);

      view.dispatch({
        changes: { from: 1, insert: " Title" },
        selection: { anchor: doc.length + 6 },
      });

      expect(hides(inline(view).decorations, 0, 1)).toBeGreaterThan(0);
    } finally {
      unmount(view);
    }
  });

  it("keeps an empty wikilink's brackets and conceals a filled one off-caret", () => {
    const doc = "[[]]\n\ntail";
    const view = mount(doc, doc.length);
    try {
      focus(view);
      expect(hides(inline(view).decorations, 0, 4)).toBe(0);

      view.dispatch({
        changes: { from: 2, insert: "a" },
        selection: { anchor: doc.length + 1 },
      });

      expect(hides(inline(view).decorations, 0, 5)).toBeGreaterThan(0);
    } finally {
      unmount(view);
    }
  });

  it("reveals immediately when state is swapped into an already focused view", async () => {
    const view = mount("plain prose", 0);
    try {
      view.focus();
      expect(view.hasFocus).toBe(true);

      const next = EditorState.create({
        doc: "# Heading\n\nplain",
        selection: { anchor: 0 },
        extensions: createEditorExtensions(config),
      });
      ensureCompleteParse(next);
      view.setState(next);

      // The recreated plugin constructor reads the live view focus: no
      // blur/focus cycle before the first caret move reveals.
      expect(hides(inline(view).decorations, 0, 2)).toBe(0);
      expect(classes(inline(view).decorations, 0, 2)).toContain(
        "cm-live-block-mark",
      );
      await vi.waitFor(() => {
        expect(view.state.field(livePreviewField).hasFocus).toBe(true);
      });
    } finally {
      unmount(view);
    }
  });

  it("maps during IME composition and reconciles when it ends", () => {
    const doc = "**bold** tail";
    const view = mount(doc, 4);
    try {
      view.dispatch({ effects: setPreviewFocus.of(true) });
      expect(hides(inline(view).decorations, 0, 2)).toBe(0);

      view.dispatch({ effects: setComposing.of(true) });
      resetRebuildStats();
      view.dispatch({
        changes: { from: 4, insert: "x" },
        selection: { anchor: 5 },
      });
      expect(rebuildStats.builds).toBe(0);

      view.dispatch({ effects: setComposing.of(false) });
      expect(rebuildStats.builds).toBeGreaterThan(0);
      // Reconciled against the new selection, not left mapped mid-composition.
      expect(hides(inline(view).decorations, 0, 2)).toBe(0);
    } finally {
      unmount(view);
    }
  });

  it("defers while the visible tree is incomplete and catches up when it grows", () => {
    const sections: string[] = [];
    for (let i = 0; i < 400; i += 1) {
      sections.push(`## Section ${i}\n\nword word word word\n\n`);
    }
    const view = mount(sections.join(""), 0, { complete: false });
    try {
      // The inline tier only needs the tree to cover what the viewport shows;
      // pretend the whole document is visible so the parse frontier really is
      // short of it.
      Object.defineProperty(view, "visibleRanges", {
        configurable: true,
        get: () => [{ from: 0, to: view.state.doc.length }],
      });
      resetRebuildStats();
      view.dispatch({ selection: { anchor: 10 } });
      expect(rebuildStats.builds).toBe(0);

      forceParsing(view, view.state.doc.length, 10_000);
      view.dispatch({ effects: rebuildPreview.of(null) });
      expect(rebuildStats.builds).toBeGreaterThan(0);
    } finally {
      unmount(view);
    }
  });

  it("rebuilds when the tree covers the visible ranges even if overscan is incomplete", () => {
    const sections: string[] = [];
    for (let i = 0; i < 400; i += 1) {
      sections.push(`## Section ${i}\n\nword word word word\n\n`);
    }
    const view = mount(sections.join(""), 0, { complete: false });
    try {
      const parsed = syntaxTree(view.state).length;
      expect(parsed).toBeGreaterThan(0);
      expect(parsed).toBeLessThan(view.state.doc.length);
      // What the user can see is parsed; the block tier's overscan is not.
      Object.defineProperty(view, "visibleRanges", {
        configurable: true,
        get: () => [{ from: 0, to: parsed }],
      });
      view.dispatch({
        effects: setPreviewWindow.of({
          window: { from: 0, to: view.state.doc.length },
          coverage: { from: 0, to: view.state.doc.length },
          mode: "window",
        }),
      });
      expect(view.state.field(livePreviewField).window.to).toBe(
        view.state.doc.length,
      );

      resetRebuildStats();
      view.dispatch({ selection: { anchor: 10 } });
      // The inline tier judges its own visible window, not the block overscan.
      expect(rebuildStats.builds).toBeGreaterThan(0);
    } finally {
      unmount(view);
    }
  });

  it("provides inline atoms that never overlap the block tier's atoms", () => {
    const doc = "x **bold** y";
    const view = mount(doc, 0);
    try {
      focus(view);
      const inlineKeys = spanKeys(inline(view).atomicRanges);
      const blockKeys = spanKeys(
        view.state.field(livePreviewField).blockAtomicRanges,
      );
      expect(inlineKeys.size).toBeGreaterThan(0);
      for (const key of inlineKeys) expect(blockKeys.has(key)).toBe(false);

      // Both providers are wired into the view's atomic ranges.
      const rendered = new Set<string>();
      for (const source of view.state.facet(EditorView.atomicRanges)) {
        source(view).between(0, 1e9, (from, to) => {
          rendered.add(`${from}:${to}`);
        });
      }
      for (const key of inlineKeys) expect(rendered.has(key)).toBe(true);
      for (const key of blockKeys) expect(rendered.has(key)).toBe(true);
    } finally {
      unmount(view);
    }
  });
});
