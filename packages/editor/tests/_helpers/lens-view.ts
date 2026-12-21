/**
 * Shared fixture for the EditorLens suites: one document with a table block,
 * one block-widget spec, one mounted view. The three lens suites differ in what
 * they assert, never in what they mount — a second copy of this fixture would
 * drift the moment the kernel contract changes.
 */
import { EditorView } from "@codemirror/view";
import {
  defineBlockWidget,
  type BlockWidgetSpec,
} from "../../src/block-widgets/registry";
import { tableBlockSpec } from "../../src/block-widgets/table-widget";
import { livePreviewPlugin } from "../../src/preview/live-preview";
import { renderModeFacet } from "../../src/preview/render-mode";
import { createEditorState } from "./parse-markdown";
import { forceCompleteParse } from "./force-complete-parse";

interface ProbeLike {
  node: string;
}

export const LENS_TABLE_DOC = [
  "intro paragraph",
  "",
  "| A | B |",
  "|---|---|",
  "| 1 | 2 |",
  "",
  "tail",
].join("\n");

export const lensTableSpec: BlockWidgetSpec = {
  id: "lens-table",
  claim: (probe: ProbeLike) => probe.node === "Table",
  mount: () => ({ el: document.createElement("div") }),
  height: () => 40,
  events: "own",
  editTrigger: "explicit",
};

/** Production table spec tagged so the same document exercises a real spec. */
export const lensProductionTableSpec: BlockWidgetSpec = tableBlockSpec;

export function mountLensView(doc = LENS_TABLE_DOC) {
  const state = createEditorState(doc, {
    selection: doc.length,
    extensions: [
      defineBlockWidget(lensTableSpec),
      defineBlockWidget(lensProductionTableSpec),
      renderModeFacet.of("live"),
      livePreviewPlugin,
    ],
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const view = new EditorView({ state, parent: host });
  forceCompleteParse(view);
  return { view, host };
}
