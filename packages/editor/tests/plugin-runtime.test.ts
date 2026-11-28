import { describe, expect, it, vi } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  buildPluginExtensions,
  parsePluginExtension,
} from "../src/plugin-runtime";
import { buildPreviewState } from "../src/preview/collector";
import { createBasaltGrammar } from "../src/syntax/registry";
import { renderModeFacet } from "../src/preview/render-mode";

describe("plugin-runtime — parsePluginExtension", () => {
  it("parses valid keymap JSON payload", () => {
    const json = JSON.stringify({
      bindings: [{ key: "Ctrl-k", command: "test:cmd" }],
    });
    expect(parsePluginExtension("keymap", json)).toEqual({
      kind: "keymap",
      bindings: [{ key: "Ctrl-k", command: "test:cmd" }],
    });
  });

  it("parses valid block-widget JSON payload", () => {
    const json = JSON.stringify({
      tag: "x-name",
      className: "cm-plugin-x-name",
      template: '<div class="card">{{body}}</div>',
    });
    expect(parsePluginExtension("block-widget", json)).toEqual({
      kind: "block-widget",
      tag: "x-name",
      className: "cm-plugin-x-name",
      template: '<div class="card">{{body}}</div>',
    });
  });

  it("returns null on invalid JSON", () => {
    expect(parsePluginExtension("keymap", "{not json")).toBeNull();
  });

  it("returns null when the payload is not a JSON object", () => {
    for (const payload of ["42", '"text"', "[]", "null"]) {
      expect(parsePluginExtension("keymap", payload)).toBeNull();
      expect(parsePluginExtension("block-widget", payload)).toBeNull();
    }
  });

  it("rejects removed kinds with a warning naming the kind", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      for (const kind of ["decoration", "state-field", "view-plugin"]) {
        expect(parsePluginExtension(kind, "{}")).toBeNull();
        expect(warn).toHaveBeenLastCalledWith(expect.stringContaining(kind));
      }
    } finally {
      warn.mockRestore();
    }
  });

  it("rejects block-language aliases, case-insensitively", () => {
    for (const tag of [
      "dql",
      "dataview",
      "tasks",
      "task",
      "mermaid",
      "TASKS",
      " DATAVIEW ",
    ]) {
      expect(
        parsePluginExtension("block-widget", JSON.stringify({ tag })),
      ).toBeNull();
    }
  });

  it("leaves code-language-only tags free for plugins", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      for (const tag of ["math", "html"]) {
        expect(
          parsePluginExtension("block-widget", JSON.stringify({ tag })),
        ).not.toBeNull();
      }
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("requires a non-empty block-widget tag", () => {
    expect(
      parsePluginExtension("block-widget", JSON.stringify({ tag: "" })),
    ).toBeNull();
    expect(
      parsePluginExtension("block-widget", JSON.stringify({ tag: "   " })),
    ).toBeNull();
    expect(
      parsePluginExtension("block-widget", JSON.stringify({ tag: 7 })),
    ).toBeNull();
  });

  it("rejects non-string block-widget className or template", () => {
    expect(
      parsePluginExtension(
        "block-widget",
        JSON.stringify({ tag: "x-stats", className: 1 }),
      ),
    ).toBeNull();
    expect(
      parsePluginExtension(
        "block-widget",
        JSON.stringify({ tag: "x-stats", template: ["<b>"] }),
      ),
    ).toBeNull();
  });

  it("requires keymap bindings to be {key, command} strings", () => {
    expect(
      parsePluginExtension("keymap", JSON.stringify({ bindings: "nope" })),
    ).toBeNull();
    expect(
      parsePluginExtension(
        "keymap",
        JSON.stringify({ bindings: [{ key: "Mod-k" }] }),
      ),
    ).toBeNull();
    expect(
      parsePluginExtension(
        "keymap",
        JSON.stringify({ bindings: [{ key: 1, command: "cmd" }] }),
      ),
    ).toBeNull();
    expect(
      parsePluginExtension("keymap", JSON.stringify({ bindings: [null] })),
    ).toBeNull();
  });

  it("warns exactly once per rejected payload, naming the reason", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(
        parsePluginExtension("block-widget", JSON.stringify({ tag: "dql" })),
      ).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("reserved");

      expect(
        parsePluginExtension(
          "keymap",
          JSON.stringify({ bindings: [{ key: "Mod-k" }] }),
        ),
      ).toBeNull();
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn.mock.calls[1][0]).toContain("bindings");
    } finally {
      warn.mockRestore();
    }
  });
});

describe("plugin-runtime — buildPluginExtensions", () => {
  it("builds extensions from a keymap spec", () => {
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

  it("builds extensions from a block-widget spec", () => {
    const exts = buildPluginExtensions([
      { kind: "block-widget", tag: "x-stats" },
    ]);
    expect(exts.length).toBeGreaterThan(0);
  });

  it("refuses directly-constructed reserved block-widget specs", () => {
    for (const tag of ["dql", "TASKS", " dataview "]) {
      expect(buildPluginExtensions([{ kind: "block-widget", tag }])).toEqual(
        [],
      );
    }
  });

  it("warns exactly once when dropping a reserved block-widget spec", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(
        buildPluginExtensions([{ kind: "block-widget", tag: "dql" }]),
      ).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("reserved");
    } finally {
      warn.mockRestore();
    }
  });

  it("warns exactly once when dropping an empty block-widget tag", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(
        buildPluginExtensions([{ kind: "block-widget", tag: "  " }]),
      ).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("non-empty");
    } finally {
      warn.mockRestore();
    }
  });

  it("warns exactly once for an unknown kind and still returns no extension", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const specs = [
        { kind: "decoration", html: "<img onerror=alert(1)>" },
      ] as unknown as Parameters<typeof buildPluginExtensions>[0];
      expect(buildPluginExtensions(specs)).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("decoration");
    } finally {
      warn.mockRestore();
    }
  });

  it("validates keymap bindings handed straight to the builder", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const specs = [
        { kind: "keymap", bindings: [{ key: 1, command: "cmd" }] },
      ] as unknown as Parameters<typeof buildPluginExtensions>[0];
      expect(buildPluginExtensions(specs)).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("bindings");
    } finally {
      warn.mockRestore();
    }
  });

  it("ignores removed kinds without throwing", () => {
    const removed = [
      { kind: "decoration", ranges: [[0, 5]], class: "gone" },
      { kind: "state-field", id: "gone" },
      { kind: "view-plugin", id: "gone" },
    ] as unknown as Parameters<typeof buildPluginExtensions>[0];
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(buildPluginExtensions(removed)).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(3);
    } finally {
      warn.mockRestore();
    }
  });

  it("sanitizes block-widget templates before they reach the DOM", () => {
    const spec = parsePluginExtension(
      "block-widget",
      JSON.stringify({
        tag: "x-stats",
        template: "<img src=x onerror=alert(1)>{{body}}",
      }),
    );
    expect(spec).not.toBeNull();

    const doc = "\n```x-stats\nbody\n```\n\ntail";
    // Registration happens before grammar construction: the single grammar
    // folds the current descriptor rows at creation time.
    const pluginExtensions = buildPluginExtensions([spec!]);
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [
        markdown({
          base: markdownLanguage,
          extensions: createBasaltGrammar(),
        }),
        ...pluginExtensions,
        renderModeFacet.of("live"),
      ],
    });

    // The plugin spec participates in the kernel walk like any other.
    const preview = buildPreviewState(state, false);
    let widget:
      | {
          descriptor?: { specId?: string };
          toDOM?: (view: EditorView) => HTMLElement;
        }
      | undefined;
    preview.decorations.between(0, state.doc.length, (_from, _to, deco) => {
      const candidate = (
        deco.spec as {
          widget?: {
            descriptor?: { specId?: string };
            toDOM?: (view: EditorView) => HTMLElement;
          };
        }
      ).widget;
      if (candidate?.descriptor?.specId === "plugin-block-x-stats") {
        widget = candidate;
      }
    });
    expect(widget?.toDOM).toBeTypeOf("function");

    const view = new EditorView({ state });
    try {
      const html = widget!.toDOM!(view).innerHTML;
      expect(html).toContain("body");
      expect(html).not.toContain("onerror");
    } finally {
      view.destroy();
    }
  });
});
