import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions } from "../../src/editor";
import { inlineDecorations } from "../../src/preview/live-preview";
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
