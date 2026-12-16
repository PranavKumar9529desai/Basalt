/**
 * Every root that renders authored note prose opts into the shared content
 * scope by carrying .sat-prose (spec #430). This is the mount-level half of
 * the contract; the declaration half lives in prose-scope.test.ts.
 */
import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions } from "../../src/editor";
import {
  ensureCompleteParse,
  forceCompleteParse,
} from "../_helpers/force-complete-parse";
import type { EditorConfig } from "../../src/types";

function config(): EditorConfig {
  return {
    onFetchLinks: async () => [],
    onFetchTags: async () => [],
    onOpenLink: () => {},
  };
}

function mount(doc: string): EditorView {
  const after = doc.indexOf("after");
  const state = EditorState.create({
    doc,
    selection: { anchor: after >= 0 ? after : doc.length },
    extensions: createEditorExtensions(config()),
  });
  ensureCompleteParse(state);
  const view = new EditorView({ state });
  forceCompleteParse(view);
  document.body.appendChild(view.dom);
  return view;
}

function teardown(view: EditorView): void {
  view.destroy();
  view.dom.remove();
}

describe("prose content scope opt-in", () => {
  it("marks the raw-HTML block root as prose", () => {
    const view = mount("<div>raw html</div>\n\nafter\n");
    const block = view.dom.querySelector<HTMLElement>(".cm-live-html-block");
    expect(block).not.toBeNull();
    expect(block!.classList.contains("sat-prose")).toBe(true);
    teardown(view);
  });

  it("marks the table content root as prose", () => {
    const view = mount("| a | b |\n| --- | --- |\n| 1 | 2 |\n\nafter\n");
    const table = view.dom.querySelector<HTMLElement>(".cm-table-block");
    expect(table).not.toBeNull();
    expect(table!.classList.contains("sat-prose")).toBe(true);
    teardown(view);
  });
});
