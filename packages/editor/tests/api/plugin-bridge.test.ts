/**
 * T4 Prototype — CM6 Plugin Bridge validation.
 *
 * Validates the declarative spec→Extension path works and stays within
 * the 16ms frame budget. Throwaway check, not a production seam.
 */
import { describe, expect, it } from "vitest";
import { EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  type Decoration,
  type DecorationSet,
} from "@codemirror/view";
import {
  buildPluginExtensions,
  demo,
} from "../../src/prototypes/plugin-bridge";

/** Mount a minimal EditorView in jsdom. */
function mountView(doc: string, extensions: Extension[]): EditorView {
  return new EditorView({
    state: EditorState.create({ doc, extensions }),
    parent: document.body,
  });
}

/** Collect class names from all DecorationSets a view exposes. */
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

/** Count widgets across all DecorationSets a view exposes. */
function countWidgets(view: EditorView): number {
  const facets = view.state.facet(EditorView.decorations);
  let n = 0;
  for (const entry of facets) {
    const ds: DecorationSet = typeof entry === "function" ? entry(view) : entry;
    ds.between(0, 1e9, (_from: number, _to: number, value: Decoration) => {
      if (value.spec.widget) n++;
    });
  }
  return n;
}

describe("T4 — plugin bridge: spec kinds", () => {
  it("builds all four spec kinds without throwing", () => {
    const { timings } = demo();
    expect(timings.kinds.length).toBeGreaterThan(0);
    const unique = new Set(timings.kinds);
    expect(unique.has("decoration")).toBe(true);
    expect(unique.has("keymap")).toBe(true);
    expect(unique.has("state-field")).toBe(true);
    expect(unique.has("view-plugin")).toBe(true);
  });

  it("builds 3 plugin spec bundles in <16ms", () => {
    const t0 = performance.now();
    const { dataview, callout, vim } = demo();
    const buildMs = performance.now() - t0;

    expect(dataview.length + callout.length + vim.length).toBeGreaterThan(0);
    expect(buildMs).toBeLessThan(16);
  });
});

describe("T4 — decoration spec produces real CM6 decorations", () => {
  it("applies a class-based decoration to matching ranges", () => {
    const extensions = buildPluginExtensions({
      pluginId: "deco-test",
      extensions: [
        {
          kind: "decoration",
          ranges: [[0, 5]],
          class: "plugin-test-highlight",
        },
      ],
    });

    const view = mountView("Hello world", extensions);
    expect(collectClasses(view)).toContain("plugin-test-highlight");
    view.destroy();
  });

  it("applies a widget decoration to a point range", () => {
    const extensions = buildPluginExtensions({
      pluginId: "widget-test",
      extensions: [
        {
          kind: "decoration",
          ranges: [[5, 5]],
          widget: { tag: "span", html: "<em>plugin widget</em>" },
        },
      ],
    });

    const view = mountView("Hello world", extensions);
    expect(countWidgets(view)).toBe(1);
    view.destroy();
  });
});

describe("T4 — keymap spec registers bindings", () => {
  it("keymap extension is present", () => {
    const extensions = buildPluginExtensions({
      pluginId: "keymap-test",
      extensions: [
        {
          kind: "keymap",
          bindings: [{ key: "Mod-d", command: "plugin:toggle" }],
        },
      ],
    });

    expect(extensions.length).toBe(1);
    expect(extensions[0]).toBeTruthy();
  });
});

describe("T4 — state-field spec linePattern decorations", () => {
  it("decorates lines matching the regex pattern", () => {
    const extensions = buildPluginExtensions({
      pluginId: "statefield-test",
      extensions: [
        {
          kind: "state-field",
          id: "test/lines",
          initial: null,
          decorations: {
            lineClass: "plugin-query-line",
            linePattern: "\\[!query\\]",
          },
        },
      ],
    });

    const view = mountView("line 1\n[!query] SELECT *\nline 3", extensions);
    expect(collectClasses(view)).toContain("plugin-query-line");
    view.destroy();
  });
});
