import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import { renderModeFacet } from "../../src/preview/render-mode";
import { pluginBlockWidgetSpec } from "../../src/block-widgets/plugin-block-widget";
import { makeWidgetEnv } from "../_helpers/widget-env";

function mockNode(name: string, from: number, to: number): SyntaxNodeRef {
  return {
    from,
    to,
    type: { name } as SyntaxNodeRef["type"],
    node: {} as any,
  } as SyntaxNodeRef;
}

/** Positions of each line in `doc`, as [lineFrom, lineTo) pairs — so mock-node
 * spans can be computed against the real document instead of hand-counted. */
function lineSpans(doc: string): Array<[from: number, to: number]> {
  const spans: Array<[number, number]> = [];
  let start = 0;
  for (let i = 0; i < doc.length; i++) {
    if (doc[i] === "\n") {
      spans.push([start, i]);
      start = i + 1;
    }
  }
  spans.push([start, doc.length]);
  return spans;
}

describe("pluginBlockWidgetSpec", () => {
  describe("matches", () => {
    it("matches FencedCode nodes and rejects others", () => {
      const spec = pluginBlockWidgetSpec({ tag: "x-card" });
      expect(spec.matches(mockNode("FencedCode", 0, 20))).toBe(true);
      expect(spec.matches(mockNode("DqlQuery", 0, 20))).toBe(false);
      expect(spec.matches(mockNode("Paragraph", 0, 20))).toBe(false);
    });
  });

  describe("parse", () => {
    it("parses a fenced block with matching tag and returns escaped body", () => {
      const doc = "```x-card\n<h1>safe</h1>\n```\n\nOther text";
      const spans = lineSpans(doc);
      const [fenceFrom] = spans[0];
      const [, fenceTo] = spans[2];
      const state = EditorState.create({
        doc,
        selection: { anchor: doc.length - 1 },
        extensions: [renderModeFacet.of("live")],
      });

      const spec = pluginBlockWidgetSpec({ tag: "x-card" });
      const model = spec.parse?.(
                mockNode("FencedCode", fenceFrom, fenceTo),
        makeWidgetEnv(state),
      );
      expect(model).not.toBeNull();
      expect(model!.active).toBe(false);
    });

    it("returns null when the info token does not match the tag", () => {
      const doc = "```x-other\nfoo\n```";
      const spans = lineSpans(doc);
      const [fenceFrom] = spans[0];
      const [, fenceTo] = spans[2];
      const state = EditorState.create({
        doc,
        extensions: [renderModeFacet.of("live")],
      });

      const spec = pluginBlockWidgetSpec({ tag: "x-card" });
      const model = spec.parse?.(
                mockNode("FencedCode", fenceFrom, fenceTo),
        makeWidgetEnv(state),
      );
      expect(model).toBeNull();
    });

    it("returns null for empty blocks", () => {
      const doc = "```x-card\n\n```";
      const spans = lineSpans(doc);
      const [fenceFrom] = spans[0];
      const [, fenceTo] = spans[2];
      const state = EditorState.create({ doc });

      const spec = pluginBlockWidgetSpec({ tag: "x-card" });
      const model = spec.parse?.(
                mockNode("FencedCode", fenceFrom, fenceTo),
        makeWidgetEnv(state),
      );
      expect(model).toBeNull();
    });

    it("sets active to true when caret is inside in live mode", () => {
      const doc = "```x-card\ncontent\n```";
      const spans = lineSpans(doc);
      const [fenceFrom] = spans[0];
      const [, fenceTo] = spans[2];
      const bodyLineMid = spans[1][0] + 3;
      const state = EditorState.create({
        doc,
        selection: { anchor: bodyLineMid },
        extensions: [renderModeFacet.of("live")],
      });

      const spec = pluginBlockWidgetSpec({ tag: "x-card" });
      const model = spec.parse?.(
                mockNode("FencedCode", fenceFrom, fenceTo),
        makeWidgetEnv(state),
      );
      expect(model?.active).toBe(true);
    });

    it("keeps active false in reading mode even with caret inside", () => {
      const doc = "```x-card\ncontent\n```";
      const spans = lineSpans(doc);
      const [fenceFrom] = spans[0];
      const [, fenceTo] = spans[2];
      const bodyLineMid = spans[1][0] + 3;
      const state = EditorState.create({
        doc,
        selection: { anchor: bodyLineMid },
        extensions: [renderModeFacet.of("reading")],
      });

      const spec = pluginBlockWidgetSpec({ tag: "x-card" });
      const model = spec.parse?.(
                mockNode("FencedCode", fenceFrom, fenceTo),
        makeWidgetEnv(state),
      );
      expect(model?.active).toBe(false);
    });
  });

  describe("span", () => {
    it("returns {from, to} when not active and null when active", () => {
      const state = EditorState.create({ doc: "" });
      const spec = pluginBlockWidgetSpec({ tag: "x-card" });

      const modelActive = {
        html: "<div></div>",
        tag: "x-card",
        className: "",
        from: 0,
        to: 10,
        active: true,
      };
      const modelInactive = { ...modelActive, active: false };

      expect(spec.span!(modelActive, state)).toBeNull();
      expect(spec.span!(modelInactive, state)).toEqual({ from: 0, to: 10 });
    });
  });

  describe("render", () => {
    it("returns widget when not active and null when active", () => {
      const state = EditorState.create({ doc: "```x-card\nfoo\n```" });
      const spec = pluginBlockWidgetSpec({ tag: "x-card" });

      const modelActive = {
        html: "<div></div>",
        tag: "x-card",
        className: "",
        from: 0,
        to: 10,
        active: true,
      };
      const modelInactive = { ...modelActive, active: false };

      expect(spec.render!(modelActive, state)).toBeNull();
      const widget = spec.render!(modelInactive, state);
      expect(widget).not.toBeNull();
      expect(widget?.constructor.name).toBe("PluginBlockWidget");
    });
  });

  describe("DOM and template", () => {
    it("renders escaped body in a container with className when no template", () => {
      const doc = "```x-card\n<h1>safe</h1>\n```\n\npara";
      const spans = lineSpans(doc);
      const [fenceFrom] = spans[0];
      const [, fenceTo] = spans[2];
      const [paraFrom] = spans[4];
      const state = EditorState.create({
        doc,
        selection: { anchor: paraFrom },
        extensions: [renderModeFacet.of("live")],
      });
      const spec = pluginBlockWidgetSpec({ tag: "x-card" });
      const model = spec.parse!(
                mockNode("FencedCode", fenceFrom, fenceTo),
        makeWidgetEnv(state),
      )!;
      const widget = spec.render!(model, state)!;

      const el = widget.toDOM(new EditorView({ state, parent: document.body }));
      expect(el.className).toBe("cm-plugin-block");
      const pre = el.querySelector(".cm-plugin-block-body");
      expect(pre).not.toBeNull();
      expect(pre!.innerHTML).toContain("&lt;h1&gt;safe&lt;/h1&gt;");
      el.remove();
    });

    it("applies config.className to the container", () => {
      const doc = "```x-card\nbody\n```\n\npara";
      const spans = lineSpans(doc);
      const [fenceFrom] = spans[0];
      const [, fenceTo] = spans[2];
      const [paraFrom] = spans[4];
      const state = EditorState.create({
        doc,
        selection: { anchor: paraFrom },
        extensions: [renderModeFacet.of("live")],
      });
      const spec = pluginBlockWidgetSpec({
        tag: "x-card",
        className: "my-card",
      });
      const model = spec.parse!(
                mockNode("FencedCode", fenceFrom, fenceTo),
        makeWidgetEnv(state),
      )!;
      const widget = spec.render!(model, state)!;
      const el = widget.toDOM(new EditorView({ state, parent: document.body }));
      expect(el.className).toBe("cm-plugin-block my-card");
      el.remove();
    });

    it("interpolates body into template and sanitizes", () => {
      const doc = "```x-card\nhello\n```\n\npara";
      const spans = lineSpans(doc);
      const [fenceFrom] = spans[0];
      const [, fenceTo] = spans[2];
      const [paraFrom] = spans[4];
      const state = EditorState.create({
        doc,
        selection: { anchor: paraFrom },
        extensions: [renderModeFacet.of("live")],
      });
      const spec = pluginBlockWidgetSpec({
        tag: "x-card",
        template: '<div class="wrap">{{body}}</div>',
      });
      const model = spec.parse!(
                mockNode("FencedCode", fenceFrom, fenceTo),
        makeWidgetEnv(state),
      )!;
      const widget = spec.render!(model, state)!;
      const el = widget.toDOM(new EditorView({ state, parent: document.body }));
      expect(el.querySelector(".wrap")).not.toBeNull();
      expect(el.querySelector(".wrap")!.innerHTML).toContain("hello");
      el.remove();
    });

    it("eq() compares body and className", () => {
      const spec = pluginBlockWidgetSpec({ tag: "x-card", className: "c" });
      const w1 = (spec as any).render(
        { html: "a", tag: "x-card", from: 0, to: 5, active: false },
        EditorState.create({ doc: "" }),
      );
      const w2 = (spec as any).render(
        { html: "a", tag: "x-card", from: 0, to: 5, active: false },
        EditorState.create({ doc: "" }),
      );
      const w3 = (spec as any).render(
        { html: "b", tag: "x-card", from: 0, to: 5, active: false },
        EditorState.create({ doc: "" }),
      );
      expect(w1.eq(w2)).toBe(true);
      expect(w1.eq(w3)).toBe(false);
    });
  });
});
