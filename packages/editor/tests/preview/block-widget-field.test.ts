import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import {
  PARSE_BUDGET_MS,
  PARSE_LOOKAHEAD_CHARS,
} from "../../src/preview/collector/constants";
import { buildPreviewWindow } from "../../src/preview/collector";

function build(doc: string) {
  const state = EditorState.create({
    doc,
    extensions: [markdown()],
  });
  return buildPreviewWindow(
    state,
    { from: 0, to: doc.length },
    { mode: "window", hasFocus: false, budgetMs: 10_000 },
  );
}

describe("block-widget StateField", () => {
  it("uses a 20 ms budget and a 2000-character lookahead", () => {
    expect(PARSE_BUDGET_MS).toBe(20);
    expect(PARSE_LOOKAHEAD_CHARS).toBe(2000);
  });

  it("publishes inline decorations separately from block widgets", () => {
    const preview = build("# Heading\n\nplain **bold** text");
    expect(preview.inlineDecorations.size).toBeGreaterThan(0);
    expect(preview.decorations.size).toBeGreaterThanOrEqual(
      preview.inlineDecorations.size + preview.blockDecorations.size - 1,
    );
  });

  it("maps both decoration sets through document changes", () => {
    const state = EditorState.create({
      doc: "# Heading\n\nplain **bold**",
      extensions: [markdown()],
    });
    const before = buildPreviewWindow(
      state,
      { from: 0, to: state.doc.length },
      { mode: "window", hasFocus: false, budgetMs: 10_000 },
    );
    const tr = state.update({
      changes: { from: 0, insert: "prefix " },
    });
    const mappedInline = before.inlineDecorations.map(tr.changes);
    const mappedBlock = before.blockDecorations.map(tr.changes);
    expect(mappedInline.size).toBe(before.inlineDecorations.size);
    expect(mappedBlock.size).toBe(before.blockDecorations.size);
  });
});
