/**
 * Block languages from note text (ADR-026 single grammar, ADR-049 arbitration).
 *
 * A fence tag that is an alias of a built-in block language reaches the
 * owning widget in both edit and reading surfaces. A tag that is not a block
 * language stays on the code-language path with its code-block chrome.
 */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import {
  blockLanguageDescriptors,
  isBlockLanguageTag,
} from "../../src/index";
import { commonBlockWidgetExtensions } from "../../src/editor-groups";
import { collectNodeNames } from "../_helpers/parse-markdown";
import { buildPreviewState } from "../../src/preview/collector";
import { renderModeReading } from "../../src/preview/render-mode";
import {
  basaltSyntaxManifests,
  createBasaltGrammar,
} from "../../src/syntax/registry";
import { allFencedBlockTags } from "../../src/syntax/fenced-blocks";
import { matchCodeLanguage } from "../../src/syntax/code-languages";

type Surface = "edit" | "reading";

function renderFence(doc: string, surface: Surface) {
  const extensions: Extension[] = [
    markdown({
      base: markdownLanguage,
      extensions: createBasaltGrammar(),
    }),
    commonBlockWidgetExtensions(),
  ];
  if (surface === "reading") extensions.push(renderModeReading);
  const state = EditorState.create({ doc, extensions });
  const tree = ensureSyntaxTree(state, state.doc.length, 10_000) ?? syntaxTree(state);
  const { decorations } = buildPreviewState(state, false);
  const specIds: string[] = [];
  const classes: string[] = [];
  decorations.between(0, state.doc.length, (_from, _to, value) => {
    const spec = value.spec as {
      widget?: { descriptor?: { specId?: string } };
      class?: string;
      className?: string;
    };
    if (spec.widget?.descriptor?.specId) specIds.push(spec.widget.descriptor.specId);
    const className = spec.class ?? spec.className;
    if (className) classes.push(className);
  });
  return { specIds, classes, nodeNames: new Set(collectNodeNames(tree)) };
}

describe("block-language aliases — widget claims from note text", () => {
  for (const surface of ["edit", "reading"] as const) {
    it(`${surface}: a task fence renders the task-query widget`, () => {
      const result = renderFence("```task\nnot done\n```", surface);
      expect(result.nodeNames.has("TasksQuery")).toBe(true);
      expect(result.specIds).toContain("tasks");
    });

    it(`${surface}: a dataview fence renders the DQL widget`, () => {
      const result = renderFence('```dataview\nTABLE FROM "docs"\n```', surface);
      expect(result.nodeNames.has("DqlQuery")).toBe(true);
      expect(result.specIds).toContain("dql");
    });

    it(`${surface}: a code language stays highlighted code`, () => {
      expect(matchCodeLanguage("json")).not.toBeNull();
      const result = renderFence('```json\n{"a": 1}\n```', surface);
      expect(result.nodeNames.has("FencedCode")).toBe(true);
      expect(result.specIds).toEqual([]);
      expect(result.classes.some((name) => name.includes("cm-live-code"))).toBe(
        true,
      );
      expect(isBlockLanguageTag("json")).toBe(false);
    });
  }

  it("code-language-only tags claim no block widget", () => {
    // Behaviour before consolidation: `math` and `html` are widgets for
    // BlockMath/HTMLBlock nodes, not for those fence tags. Dropping them from
    // the block-language reservation therefore cannot change rendering.
    for (const tag of ["math", "html"]) {
      for (const surface of ["edit", "reading"] as const) {
        const result = renderFence(`\`\`\`${tag}\nbody\n\`\`\``, surface);
        expect(result.nodeNames.has("FencedCode")).toBe(true);
        expect(result.specIds).toEqual([]);
      }
    }
  });
});

describe("block-language descriptors — derived reservation", () => {
  it("reserves exactly the union of descriptor aliases", () => {
    const aliases = blockLanguageDescriptors().flatMap((row) => row.aliases);
    expect(aliases.length).toBeGreaterThan(0);
    for (const alias of aliases) expect(isBlockLanguageTag(alias)).toBe(true);
    for (const tag of ["json", "js", "math", "html", "kanban"]) {
      expect(isBlockLanguageTag(tag)).toBe(false);
    }
  });

  it("derives the fence map and grammar manifest rows from the descriptors", () => {
    const descriptors = blockLanguageDescriptors();
    const fenceMap = allFencedBlockTags();
    for (const row of descriptors) {
      const manifest = basaltSyntaxManifests.find((entry) => entry.id === row.id);
      expect(manifest?.nodeNames).toEqual([row.nodeName]);
      expect(manifest?.fixtures).toHaveLength(row.aliases.length);
      for (const alias of row.aliases) {
        expect(fenceMap[alias]).toBe(row.nodeName);
      }
    }
  });
});
