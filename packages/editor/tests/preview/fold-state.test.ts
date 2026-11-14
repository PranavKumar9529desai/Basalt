import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { codeFolding, foldEffect, foldedRanges } from "@codemirror/language";
import { markdown } from "@codemirror/lang-markdown";
import { captureFoldInfo, foldEffectsFor } from "../../src/preview/fold-state";
import { foldsExtension } from "../../src/preview/folds";

function stateFor(doc: string) {
  return EditorState.create({
    doc,
    extensions: [markdown(), codeFolding(), foldsExtension],
  });
}

describe("fold state", () => {
  it("captures folded line ranges and restores them on the same document", () => {
    const state = stateFor("# A\n\nbody\n\n# B\n\nmore");
    const folded = state.update({
      effects: foldEffect.of({ from: 0, to: 3 }),
    }).state;
    expect(foldedRanges(folded).size).toBe(1);

    const info = captureFoldInfo(folded);
    expect(info.folds).toEqual([{ from: 1, to: 1 }]);

    const restored = stateFor("# A\n\nbody\n\n# B\n\nmore").update({
      effects: foldEffectsFor(state, info),
    }).state;
    expect(foldedRanges(restored).size).toBe(1);
  });

  it("drops the captured folds when the document line count changed", () => {
    const state = stateFor("# A\n\nbody");
    const info = { lines: 99, folds: [{ from: 1, to: 2 }] };
    expect(foldEffectsFor(state, info)).toEqual([]);
  });
});
