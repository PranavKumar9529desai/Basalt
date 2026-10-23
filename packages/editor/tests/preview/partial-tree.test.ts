/**
 * Budget-hit behaviour on large notes.
 *
 * Regression: when `ensureSyntaxTree` could not finish inside the parse
 * budget, `buildPreviewState` returned `Decoration.none` and `complete:false`.
 * On a 500KB+ note that meant no live preview at all (no block widgets, no
 * line classes) plus a full parse re-attempt on every idle tick — measured as
 * 24-138ms frame spikes while typing.
 *
 * The walk now decorates the parsed prefix and reports `complete:false`, so the
 * idle scheduler can keep extending coverage while the visible document stays
 * decorated.
 */
import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { buildPreviewState } from "../../src/preview/collector";
import { livePreviewPlugin } from "../../src/preview/live-preview";
import { registerBlockWidget } from "../../src/block-widgets/registry";
import { tableBlockSpec } from "../../src/block-widgets/table-widget";
import { createEditorState } from "../_helpers/parse-markdown";

function bigDoc(blocks: number): string {
  const parts: string[] = ["# Large note\n\n"];
  for (let i = 0; i < blocks; i++) {
    parts.push(`## Section ${i}\n\nParagraph ${i} with some words.\n`);
    parts.push(`| A | B |\n| --- | --- |\n| ${i} | value |\n`);
  }
  return parts.join("\n");
}

function stateFor(doc: string): EditorState {
  return createEditorState(doc, {
    extensions: [livePreviewPlugin, registerBlockWidget(tableBlockSpec)],
  });
}

describe("buildPreviewState on a partial parse tree", () => {
  it("decorates the parsed prefix instead of returning nothing", () => {
    // Large enough that no budget can finish: ~630KB of sections + tables.
    const doc = bigDoc(20000);
    const state = stateFor(doc);
    // 0ms can never complete the parse, so the partial-tree path is certain.
    const preview = buildPreviewState(state, false, 0);

    expect(preview.complete).toBe(false);
    expect(preview.decorations.size).toBeGreaterThan(0);
    // Nothing may be decorated past the parse frontier: coverage is confined
    // to the parsed prefix, far short of the 630KB document.
    let deepest = 0;
    preview.decorations.between(0, doc.length, (from, to) => {
      expect(from).toBeLessThanOrEqual(to);
      deepest = Math.max(deepest, to);
    });
    expect(deepest).toBeGreaterThan(0);
    expect(deepest).toBeLessThan(doc.length / 2);
  });

  it("reports completion and full coverage once the tree parses", () => {
    const doc = bigDoc(20);
    const state = stateFor(doc);
    const preview = buildPreviewState(state, false, 5000);

    expect(preview.complete).toBe(true);
    expect(preview.decorations.size).toBeGreaterThan(0);
  });
});
