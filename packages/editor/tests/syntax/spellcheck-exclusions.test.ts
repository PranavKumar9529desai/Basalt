import { afterEach, describe, expect, it } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  DEFAULT_EDITOR_SETTINGS,
  editorSettingsCompartment,
  editorSettingsExtensions,
} from "../../src/editor-settings";
import {
  createBasaltGrammar,
  isSpellcheckExcludedNode,
  registerSyntaxManifest,
  unregisterSyntaxManifest,
} from "../../src/syntax/registry";
import {
  buildSpellcheckExclusionDecorations,
  isPositionSpellcheckExcluded,
} from "../../src/syntax/spellcheck-exclusions";
import { rebuildPreview } from "../../src/preview/live-preview";

function createTestView(doc: string, spellcheck = true): EditorView {
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
        editorSettingsCompartment.of(
          editorSettingsExtensions({ ...DEFAULT_EDITOR_SETTINGS, spellcheck }),
        ),
      ],
    }),
    parent: document.body,
  });
  // Exclusions are tree-derived; a partial tree silently drops some ranges.
  ensureSyntaxTree(view.state, view.state.doc.length, 10_000);
  view.dispatch({ effects: rebuildPreview.of(null) });
  return view;
}

function excludedSlices(view: EditorView): string[] {
  const decoSet = buildSpellcheckExclusionDecorations(view);
  const out: string[] = [];
  const iter = decoSet.iter();
  while (iter.value) {
    expect(iter.value.spec.attributes?.spellcheck).toBe("false");
    out.push(view.state.sliceDoc(iter.from, iter.to));
    iter.next();
  }
  return out;
}

describe("syntax-aware spellcheck exclusions", () => {
  const views: EditorView[] = [];

  afterEach(() => {
    while (views.length > 0) {
      views.pop()?.destroy();
    }
    unregisterSyntaxManifest("test-custom-excluded");
  });

  it("resolves built-in CommonMark and Basalt manifest exclusions", () => {
    for (const node of [
      "FencedCode",
      "CodeBlock",
      "InlineCode",
      "URL",
      "Autolink",
      "HTMLBlock",
      "HTMLTag",
      "YAMLFrontMatter",
      "InlineMath",
      "BlockMath",
      "WikiLink",
      "BlockId",
      "FootnoteRef",
      "DqlQuery",
      "TasksQuery",
      "Mermaid",
    ]) {
      expect(isSpellcheckExcludedNode(node), node).toBe(true);
    }
    expect(isSpellcheckExcludedNode("Paragraph")).toBe(false);
    expect(isSpellcheckExcludedNode("ATXHeading1")).toBe(false);
  });

  it("automatically excludes plugin-contributed manifests declaring spellcheck: false", () => {
    expect(isSpellcheckExcludedNode("CustomPluginNode")).toBe(false);
    registerSyntaxManifest({
      id: "test-custom-excluded",
      description: "Test custom excluded node",
      nodeNames: ["CustomPluginNode"],
      policies: { spellcheck: false },
      fixtures: [],
    });
    expect(isSpellcheckExcludedNode("CustomPluginNode")).toBe(true);
  });

  it("decorates code, math, frontmatter, URLs, wikilinks, block IDs, and tags with spellcheck=false while leaving prose clear", () => {
    const doc = [
      "---",
      "title: MyTitle",
      "---",
      "",
      "Prose with `inlineCode` and [[WikiTarget]] and https://example.com/path.",
      "",
      "Math $E = mc^2$ and #custom-tag here. ^block-1",
      "",
      "```ts",
      "const fooBar = 1;",
      "```",
    ].join("\n");

    const view = createTestView(doc, true);
    views.push(view);

    const slices = excludedSlices(view);
    expect(slices.some((s) => s.includes("title: MyTitle"))).toBe(true);
    expect(slices).toContain("`inlineCode`");
    expect(slices).toContain("[[WikiTarget]]");
    expect(slices).toContain("https://example.com/path");
    expect(slices).toContain("$E = mc^2$");
    expect(slices).toContain("#custom-tag");
    expect(slices).toContain("^block-1");
    expect(slices.some((s) => s.includes("const fooBar = 1;"))).toBe(true);
    expect(slices.some((s) => s.includes("Prose with"))).toBe(false);

    const prosePos = doc.indexOf("Prose") + 2;
    const codePos = doc.indexOf("inlineCode") + 2;
    const tagPos = doc.indexOf("custom-tag") + 2;
    expect(isPositionSpellcheckExcluded(view.state, prosePos)).toBe(false);
    expect(isPositionSpellcheckExcluded(view.state, codePos)).toBe(true);
    expect(isPositionSpellcheckExcluded(view.state, tagPos)).toBe(true);
  });

  it("removes exclusion marks when spellcheck is disabled via compartment", () => {
    const view = createTestView("Prose with `inlineCode` here.", true);
    views.push(view);
    expect(view.contentDOM.querySelector('[spellcheck="false"]')).not.toBeNull();

    view.dispatch({
      effects: editorSettingsCompartment.reconfigure(
        editorSettingsExtensions({
          ...DEFAULT_EDITOR_SETTINGS,
          spellcheck: false,
        }),
      ),
    });
    expect(view.contentDOM.querySelector('[spellcheck="false"]')).toBeNull();
  });
});
