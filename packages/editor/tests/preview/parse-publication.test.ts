/**
 * Parse publication (issue #235). The assertions read observable state: a
 * measure phase does not publish a tree or log a nested-update error, while the
 * idle task that follows does advance the tree and resolve placeholders. No
 * scheduler internals, no elapsed-time assertions.
 */
import { describe, expect, it } from "vitest";
import { syntaxTree } from "@codemirror/language";
import { EditorView, type WidgetType } from "@codemirror/view";
import {
  livePreviewField,
  livePreviewPlugin,
  setPreviewWindow,
} from "../../src/preview/live-preview";
import { renderModeFacet } from "../../src/preview/render-mode";
import { commonBlockWidgetExtensions } from "../../src/editor-groups";
import { createEditorState } from "../_helpers/parse-markdown";

const widgets = commonBlockWidgetExtensions({
  runQuery: async () => ({ columns: [], rows: [] }) as never,
  onOpenLink: () => {},
  runTasksQuery: async () => ({ rows: [] }) as never,
});

const WINDOW_END = 6000;

function mount(): EditorView {
  const parts: string[] = ["| A | B |\n|---|---|\n| 1 | 2 |\n\n"];
  for (let i = 0; i < 900; i++) {
    parts.push(`## Section ${i}\n\nword word word word word word\n\n`);
  }
  const state = createEditorState(parts.join("\n"), {
    extensions: [
      renderModeFacet.of("reading"),
      livePreviewPlugin,
      ...widgets,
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

function hasPlaceholder(view: EditorView): boolean {
  let found = false;
  view.state.field(livePreviewField).blockDecorations.between(
    0,
    view.state.doc.length,
    (_from, _to, deco) => {
      const widget = deco.spec.widget as WidgetType | undefined;
      if (widget?.constructor.name === "UnparsedPlaceholderWidget") found = true;
    },
  );
  return found;
}

function unmount(view: EditorView): void {
  const parent = view.dom.parentElement;
  view.destroy();
  parent?.remove();
}

describe("parse publication", () => {
  it("does not publish from a measure phase", () => {
    const view = mount();
    const errors: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(String(args[0] instanceof Error ? args[0].message : args[0]));
    };
    try {
      const before = syntaxTree(view.state).length;
      expect(before).toBeLessThan(WINDOW_END);
      view.requestMeasure();
      view.measure();
      expect(syntaxTree(view.state).length).toBe(before);
      expect(
        errors.filter((message) => message.includes("EditorView.update")),
      ).toEqual([]);
    } finally {
      console.error = original;
      unmount(view);
    }
  });

  it("publishes the advanced tree from its scheduled task", async () => {
    const view = mount();
    try {
      expect(hasPlaceholder(view)).toBe(true);
      for (let i = 0; i < 300 && syntaxTree(view.state).length < WINDOW_END; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(syntaxTree(view.state).length).toBeGreaterThanOrEqual(WINDOW_END);
      expect(hasPlaceholder(view)).toBe(false);
    } finally {
      unmount(view);
    }
  });
});
