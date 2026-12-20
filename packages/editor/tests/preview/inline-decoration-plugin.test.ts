import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions } from "../../src/editor";
import {
  inlineDecorations,
  setPreviewFocus,
} from "../../src/preview/live-preview";
import {
  ensureCompleteParse,
  forceCompleteParse,
} from "../_helpers/force-complete-parse";

const config = {
  onFetchLinks: async () => [],
  onFetchTags: async () => [],
  onOpenLink: () => {},
};

function mount(doc: string): EditorView {
  const state = EditorState.create({
    doc,
    extensions: createEditorExtensions(config),
  });
  ensureCompleteParse(state);
  const view = new EditorView({ state });
  forceCompleteParse(view);
  document.body.appendChild(view.dom);
  return view;
}

describe("inline decoration plugin", () => {
  it("owns inline decorations, not the block-widget state field", () => {
    const view = mount("# Heading\n\nplain prose");
    const plugin = view.plugin(inlineDecorations);
    expect(plugin).toBeDefined();
    expect(plugin!.decorations.size).toBeGreaterThan(0);
    view.destroy();
    view.dom.remove();
  });

  it("keeps the inline set across a selection-only move in plain prose", () => {
    const view = mount("plain one\nplain two\nplain three");
    const plugin = view.plugin(inlineDecorations)!;
    const before = plugin.decorations;
    view.dispatch({ selection: { anchor: 11 } });
    expect(plugin.decorations).toBe(before);
    view.destroy();
    view.dom.remove();
  });

  it("reveals heading markers when the caret moves onto a heading with a selection-only dispatch", () => {
    const view = mount("# Heading\n\nplain prose");
    view.dispatch({ effects: setPreviewFocus.of(true) });
    view.dispatch({ selection: { anchor: 15 } });
    const plugin = view.plugin(inlineDecorations)!;
    const marksAt = (from: number, to: number): string[] => {
      const classes: string[] = [];
      plugin.decorations.between(from, to, (_f, _t, deco) => {
        if (typeof deco.spec.class === "string") classes.push(deco.spec.class);
      });
      return classes;
    };
    const hidesAt = (from: number, to: number): number => {
      let count = 0;
      plugin.decorations.between(from, to, (_f, _t, deco) => {
        if (deco.spec.class === undefined && deco.spec.widget === undefined) {
          count += 1;
        }
      });
      return count;
    };

    expect(hidesAt(0, 2)).toBeGreaterThan(0);
    expect(marksAt(0, 2)).not.toContain("cm-live-block-mark");

    view.dispatch({ selection: { anchor: 3 } });

    expect(hidesAt(0, 2)).toBe(0);
    expect(marksAt(0, 2)).toContain("cm-live-block-mark");
    view.destroy();
    view.dom.remove();
  });

  it("reveals wikilink markers when the caret enters a link on the same line", () => {
    const view = mount("see [[Note|Alias]] tail");
    view.dispatch({ effects: setPreviewFocus.of(true) });
    view.dispatch({ selection: { anchor: 0 } });
    const plugin = view.plugin(inlineDecorations)!;
    const hidesInDoc = (): number => {
      let count = 0;
      plugin.decorations.between(0, view.state.doc.length, (_f, _t, deco) => {
        if (deco.spec.class === undefined && deco.spec.widget === undefined) {
          count += 1;
        }
      });
      return count;
    };

    expect(hidesInDoc()).toBeGreaterThan(0);

    view.dispatch({ selection: { anchor: 8 } });

    expect(hidesInDoc()).toBe(0);
    view.destroy();
    view.dom.remove();
  });

  it("keeps inline ranges inside the visible segments", () => {
    const view = mount("# Head\n\nplain prose\n\n## Sub\n\nend");
    const plugin = view.plugin(inlineDecorations)!;
    const visible = view.visibleRanges.length
      ? view.visibleRanges
      : [{ from: 0, to: view.state.doc.length }];
    plugin.decorations.between(0, view.state.doc.length, (from, to) => {
      expect(
        visible.some((segment) => from >= segment.from && to <= segment.to),
      ).toBe(true);
    });
    view.destroy();
    view.dom.remove();
  });
});
