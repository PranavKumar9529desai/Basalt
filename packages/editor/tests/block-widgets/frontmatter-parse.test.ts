/**
 * Frontmatter block widget — region slicing (ADR-012 hot path) and parser
 * gating, exercised through the kernel.
 *
 * The frontmatter widget must hand the injected WASM parser ONLY the
 * frontmatter block, never the whole document. Because `YAMLFrontMatter`
 * starts at offset 0, the relative spans the parser returns are already
 * absolute.
 */
import { describe, expect, it, vi } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { basaltMarkdownExtensions } from "../_helpers/parse-markdown";
import { frontmatterBlockWidgetGroup } from "../../src/block-widgets/frontmatter-block";
import { buildPreviewState } from "../../src/preview/collector";
import type { FrontmatterModel, ParseFrontmatterFn } from "../../src/types";

function mountFrontmatter(extensions: Extension[]) {
  const doc =
    "---\ntitle: Hello\ntags: [a]\n---\n\nThis is a huge body that must not reach the parser.";
  const state = EditorState.create({
    doc,
    extensions: [
      markdown({ base: markdownLanguage, extensions: basaltMarkdownExtensions }),
      ...extensions,
    ],
  });
  const preview = buildPreviewState(state, false);
  const view = new EditorView({ state });
  try {
    let html: string | null = null;
    preview.decorations.between(0, doc.length, (_from, _to, deco) => {
      const widget = (deco.spec as { widget?: { toDOM?: (v: EditorView) => HTMLElement } })
        .widget;
      if (widget?.toDOM) html = widget.toDOM(view).outerHTML;
    });
    return html;
  } finally {
    view.destroy();
  }
}

describe("frontmatter widget parser inputs", () => {
  it("passes the parser only the frontmatter block, not the whole document", () => {
    const parser = vi.fn((_text: string): FrontmatterModel | null => null);
    mountFrontmatter([
      frontmatterBlockWidgetGroup({
        parseFrontmatter: parser as unknown as ParseFrontmatterFn,
      }),
    ]);

    expect(parser).toHaveBeenCalledTimes(1);
    const input = parser.mock.calls[0][0];
    expect(input.startsWith("---")).toBe(true);
    expect(input).toContain("tags: [a]");
    expect(input).not.toContain("huge body");
  });

  it("registers no widget when no parser is injected", () => {
    const html = mountFrontmatter([frontmatterBlockWidgetGroup({})]);
    expect(html).toBeNull();
  });
});
