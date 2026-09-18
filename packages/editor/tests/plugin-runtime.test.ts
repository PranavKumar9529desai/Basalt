import { describe, expect, it, vi } from "vitest";
import { EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  type Decoration,
  type DecorationSet,
} from "@codemirror/view";
import {
  buildPluginExtensions,
  parsePluginExtension,
} from "../src/plugin-runtime";

function mountView(doc: string, extensions: Extension[]): EditorView {
  return new EditorView({
    state: EditorState.create({ doc, extensions }),
    parent: document.body,
  });
}

function collectClasses(view: EditorView): string[] {
  const facets = view.state.facet(EditorView.decorations);
  const found: string[] = [];
  for (const entry of facets) {
    const ds: DecorationSet = typeof entry === "function" ? entry(view) : entry;
    ds.between(0, 1e9, (_from: number, _to: number, value: Decoration) => {
      if (value.spec.class) found.push(value.spec.class);
    });
  }
  return found;
}

describe("plugin-runtime — parsePluginExtension", () => {
  it("parses valid decoration JSON payload", () => {
    const json = JSON.stringify({
      ranges: [[0, 5]],
      class: "highlight-test",
    });
    const parsed = parsePluginExtension("decoration", json);
    expect(parsed).toEqual({
      kind: "decoration",
      ranges: [[0, 5]],
      class: "highlight-test",
    });
  });

  it("parses valid keymap JSON payload", () => {
    const json = JSON.stringify({
      bindings: [{ key: "Ctrl-k", command: "test:cmd" }],
    });
    const parsed = parsePluginExtension("keymap", json);
    expect(parsed).toEqual({
      kind: "keymap",
      bindings: [{ key: "Ctrl-k", command: "test:cmd" }],
    });
  });

  it("parses valid block-widget JSON payload", () => {
    const json = JSON.stringify({
      tag: "x-name",
      className: "cm-plugin-x-name",
      template: "<div class=\"card\">{{body}}</div>",
    });
    const parsed = parsePluginExtension("block-widget", json);
    expect(parsed).toEqual({
      kind: "block-widget",
      tag: "x-name",
      className: "cm-plugin-x-name",
      template: "<div class=\"card\">{{body}}</div>",
    });
  });

  it("returns null on invalid JSON", () => {
    expect(parsePluginExtension("decoration", "{not json")).toBeNull();
  });
});

describe("plugin-runtime — buildPluginExtensions", () => {
  it("builds decoration marks", () => {
    const exts = buildPluginExtensions([
      {
        kind: "decoration",
        ranges: [[0, 5]],
        class: "my-custom-mark",
      },
    ]);
    const view = mountView("Hello world", exts);
    expect(collectClasses(view)).toContain("my-custom-mark");
    view.destroy();
  });

  it("builds line decorations from state-field", () => {
    const exts = buildPluginExtensions([
      {
        kind: "state-field",
        id: "test-field",
        decorations: {
          lineClass: "query-line",
          linePattern: "QUERY",
        },
      },
    ]);
    const view = mountView("line 1\nQUERY select 1\nline 3", exts);
    expect(collectClasses(view)).toContain("query-line");
    view.destroy();
  });

  it("wires keymap onCommand option", () => {
    const onCommand = vi.fn();
    const exts = buildPluginExtensions(
      [
        {
          kind: "keymap",
          bindings: [{ key: "Mod-k", command: "my-command" }],
        },
      ],
      { onCommand },
    );
    expect(exts.length).toBeGreaterThan(0);
  });
});
