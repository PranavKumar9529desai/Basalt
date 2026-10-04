/**
 * Live Preview — tag decoration marks (ADR-038 split of live-preview.ts).
 *
 * The one viewport-scoped pass — a text regex over visible lines, not a tree
 * walk. Tags don't have their own tree nodes, so scanning the visible region
 * is cheaper than a full-document pass. See live-preview.ts for the pipeline
 * invariants (ADR-019).
 */

import type { StateField } from "@codemirror/state";
import {
  EditorView,
  type DecorationSet,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { makeCollector, type PreviewState } from "./collector";
import { handleTagsInLine } from "./inline-marks";

class TagMarksPlugin {
  decorations: DecorationSet;
  private readonly field: StateField<PreviewState>;

  constructor(view: EditorView, field: StateField<PreviewState>) {
    this.field = field;
    this.decorations = buildTagMarks(view, field);
  }

  update(update: ViewUpdate) {
    if (update.viewportChanged) {
      this.decorations = buildTagMarks(update.view, this.field);
      return;
    }
    if (update.docChanged) {
      if (mightAffectTags(update, this.decorations)) {
        this.decorations = buildTagMarks(update.view, this.field);
      } else {
        this.decorations = this.decorations.map(update.changes);
      }
    }
  }
}

/**
 * Fast-path check: returns false if doc changes did not touch any tag markers,
 * '#' characters, or existing tag decorations. When false, mapping existing
 * decorations through `update.changes` is completely identical to re-scanning.
 */
function mightAffectTags(
  update: ViewUpdate,
  decorations: DecorationSet,
): boolean {
  let affected = false;
  update.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
    if (affected) return;
    // 1. Did the edit touch an existing tag decoration?
    decorations.between(fromA, toA, () => {
      affected = true;
      return false;
    });
    if (affected) return;

    // 2. Did inserted text contain '#'?
    const insertedText = inserted.toString();
    if (insertedText.includes("#")) {
      affected = true;
      return;
    }

    // 3. Did deleted text contain '#'?
    if (
      toA > fromA &&
      update.startState.doc.sliceString(fromA, toA).includes("#")
    ) {
      affected = true;
      return;
    }

    // 4. Does any line touched by the edit currently contain '#'?
    const doc = update.state.doc;
    const startLine = doc.lineAt(fromB);
    const endLine = doc.lineAt(toB);
    let line = startLine;
    while (line.number <= endLine.number) {
      if (line.text.includes("#")) {
        affected = true;
        return;
      }
      if (line.number >= endLine.number || line.to >= doc.length) break;
      line = doc.lineAt(line.to + 1);
    }
  });
  return affected;
}

function buildTagMarks(
  view: EditorView,
  field: StateField<PreviewState>,
): DecorationSet {
  const { collector, finish } = makeCollector();
  const ranges = view.state.field(field).codeBlockRanges;

  for (const range of view.visibleRanges) {
    const startLine = view.state.doc.lineAt(range.from);
    const endLine = view.state.doc.lineAt(range.to);
    let line = startLine;
    while (line.number <= endLine.number) {
      if (line.text.includes("#")) {
        handleTagsInLine(line.from, line.text, ranges, collector);
      }
      if (line.number >= endLine.number || line.to >= view.state.doc.length)
        break;
      line = view.state.doc.lineAt(line.to + 1);
    }
  }
  return finish();
}

export const tagMarksPlugin = (field: StateField<PreviewState>) =>
  ViewPlugin.fromClass(
    class extends TagMarksPlugin {
      constructor(view: EditorView) {
        super(view, field);
      }
    },
    {
      decorations: (v) => v.decorations,
    },
  );
